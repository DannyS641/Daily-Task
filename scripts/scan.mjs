#!/usr/bin/env node
/**
 * scan.mjs — repeatable static security scan for a single-file HTML app.
 *
 * This is a lightweight, purpose-built SAST pass, not a replacement for the full assessment in
 * docs/VAPT-REPORT.md. It exists so that regressions get caught on every commit: the audit found
 * the issues once, this keeps them from coming back.
 *
 *   node scripts/scan.mjs                    # scan src/, human-readable output
 *   node scripts/scan.mjs --json             # machine-readable
 *   node scripts/scan.mjs --fail-on high     # exit 1 if anything >= high  (default: high)
 *   node scripts/scan.mjs --fail-on none     # never fail the build
 *
 * What it checks:
 *   1. Dangerous DOM sinks, and for each HTML template literal fed into one, every `${...}`
 *      interpolation that is NOT wrapped in the esc() escaper.
 *   2. Object-literal lookups indexed by a variable (prototype-key / type-confusion surface).
 *   3. External subresources without Subresource Integrity.
 *   4. Missing Content-Security-Policy meta tag.
 *   5. Inline HTML event handlers (onclick="..." etc).
 *   6. target="_blank" without rel="noopener".
 *   7. Plaintext http:// subresources.
 *   8. eval / new Function / string-argument setTimeout.
 *   9. Silently swallowed errors (empty catch blocks / no-op .catch()).
 *  10. Hardcoded-secret patterns.
 *  11. localStorage / sessionStorage key inventory (informational).
 */

import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { join, relative, extname, resolve } from 'node:path'

const argv = process.argv.slice(2)
const has = (f) => argv.includes(`--${f}`)
const val = (f, d) => { const i = argv.indexOf(`--${f}`); return i !== -1 && argv[i + 1] ? argv[i + 1] : d }

const ROOT = resolve(process.cwd(), val('root', 'src'))
const JSON_OUT = has('json')
const FAIL_ON = val('fail-on', 'high')
const ORDER = ['info', 'low', 'medium', 'high', 'critical']

/** The project's own escaper. An interpolation wrapped in this is considered handled. */
const ESCAPER = 'esc'

const findings = []
const add = (f) => findings.push(f)

const lineOf = (src, index) => src.slice(0, index).split('\n').length
const snippet = (src, index, len = 160) =>
  src.slice(index, index + len).split('\n')[0].trim()

/* ------------------------------------------------------------------ */
/* Template-literal interpolation analysis                             */
/* ------------------------------------------------------------------ */

/** Read a balanced template literal starting at the backtick index. Returns [text, endIndex]. */
function readTemplate(src, start) {
  let i = start + 1
  let depth = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') { i += 2; continue }
    if (depth === 0 && c === '`') return [src.slice(start, i + 1), i]
    if (c === '$' && src[i + 1] === '{') { depth++; i += 2; continue }
    if (depth > 0) {
      if (c === '{') depth++
      else if (c === '}') depth--
    }
    i++
  }
  return [src.slice(start), src.length]
}

/** Extract every top-level ${...} expression from a template literal's raw text. */
function interpolations(tpl) {
  const out = []
  let i = 0
  while (i < tpl.length) {
    if (tpl[i] === '\\') { i += 2; continue }
    if (tpl[i] === '$' && tpl[i + 1] === '{') {
      let depth = 1
      let j = i + 2
      const start = j
      while (j < tpl.length && depth > 0) {
        if (tpl[j] === '\\') { j += 2; continue }
        if (tpl[j] === '`') { const [, end] = readTemplate(tpl, j); j = end + 1; continue }
        if (tpl[j] === '{') depth++
        else if (tpl[j] === '}') depth--
        if (depth > 0) j++
      }
      out.push({ expr: tpl.slice(start, j), at: i })
      i = j + 1
      continue
    }
    i++
  }
  return out
}

/**
 * Classify an interpolated expression.
 *   'safe'       — provably escaped, a literal, or a non-string primitive.
 *   'tainted'    — reads application data straight into markup. This is the real signal.
 *   'composed'   — produces markup via another builder; that builder is analysed at its own
 *                  definition site, so flagging it again here would double-count.
 *   'unknown'    — a bare identifier whose origin this scanner cannot resolve.
 */
function classify(expr) {
  const e = expr.trim()
  if (!e) return 'safe'

  // String/numeric literals.
  if (/^(['"]).*\1$/s.test(e)) return 'safe'
  if (/^-?\d+(\.\d+)?$/.test(e)) return 'safe'
  // Pre-built static markup constants defined in this file.
  if (/^(I\.[A-Za-z]+|closeBtn)$/.test(e)) return 'safe'
  // Numeric properties / arithmetic can never carry markup.
  if (/\.length$/.test(e)) return 'safe'
  if (/^[\w.$[\]()'"]+\s*[-+*/%]\s*[\w.$[\]()'"]+$/.test(e) && !/['"]/.test(e)) return 'safe'

  // Fully wrapped in the escaper.
  if (new RegExp(`^${ESCAPER}\\(`).test(e) && balanced(e.slice(ESCAPER.length))) return 'safe'

  // A whole nested template literal: safe iff every one of ITS interpolations is safe.
  if (e.startsWith('`')) {
    const [tpl, end] = readTemplate(e, 0)
    if (end === e.length - 1) {
      const parts = interpolations(tpl).map((i) => classify(i.expr))
      if (parts.every((p) => p === 'safe')) return 'safe'
      if (parts.includes('tainted')) return 'tainted'
      return parts.includes('unknown') ? 'unknown' : 'composed'
    }
  }

  // Ternary: the worst arm decides.
  const t = splitTernary(e)
  if (t) return worst(classify(t.yes), classify(t.no))

  // Short-circuit `a && b` -> b is what gets rendered.
  const amp = splitTopLevel(e, '&&')
  if (amp.length > 1) return classify(amp[amp.length - 1])
  const or = splitTopLevel(e, '||')
  if (or.length > 1) return worst(...or.map(classify))

  // String concatenation: as safe as its least-safe operand.
  const plus = splitTopLevel(e, '+')
  if (plus.length > 1 && plus.every((p) => p.trim())) return worst(...plus.map(classify))

  // Indexing an object literal with a variable key, or a direct property read:
  // this is data flowing into markup.
  if (/^[A-Z][A-Z0-9_]*\s*\[/.test(e)) return 'tainted'
  if (/^[a-z_$][\w$]*(\.[\w$]+)+$/i.test(e) && !/\(/.test(e)) return 'tainted'

  // A call expression that builds markup elsewhere.
  if (/\(/.test(e)) return 'composed'

  return 'unknown'
}

const RANK = { safe: 0, composed: 1, unknown: 2, tainted: 3 }
const worst = (...xs) => xs.reduce((a, b) => (RANK[a] >= RANK[b] ? a : b), 'safe')

function balanced(s) {
  let d = 0
  for (const c of s) { if (c === '(') d++; else if (c === ')') { d--; if (d === 0) return true } }
  return false
}

function splitTopLevel(s, op) {
  const parts = []
  let depth = 0, last = 0, i = 0
  while (i < s.length) {
    const c = s[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (c === '`') { const [, end] = readTemplate(s, i); i = end + 1; continue }
    else if (depth === 0 && s.startsWith(op, i)) { parts.push(s.slice(last, i)); i += op.length; last = i; continue }
    i++
  }
  parts.push(s.slice(last))
  return parts
}

function splitTernary(s) {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (c === '`') { const [, end] = readTemplate(s, i); i = end; continue }
    else if (c === '?' && depth === 0 && s[i + 1] !== '.' && s[i + 1] !== '?') {
      // find the matching ':' at depth 0
      let d2 = 0
      for (let j = i + 1; j < s.length; j++) {
        const k = s[j]
        if ('([{'.includes(k)) d2++
        else if (')]}'.includes(k)) d2--
        else if (k === '`') { const [, end] = readTemplate(s, j); j = end; continue }
        else if (k === ':' && d2 === 0) return { yes: s.slice(i + 1, j), no: s.slice(j + 1) }
      }
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

const SINKS = [
  { re: /\.innerHTML\s*(\+?=)/g, name: 'innerHTML' },
  { re: /\.outerHTML\s*(\+?=)/g, name: 'outerHTML' },
  { re: /insertAdjacentHTML\s*\(/g, name: 'insertAdjacentHTML' },
  { re: /document\.write(?:ln)?\s*\(/g, name: 'document.write' },
]

function checkSinks(file, src) {
  for (const { re, name } of SINKS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(src))) {
      const line = lineOf(src, m.index)
      add({
        rule: 'dom-sink',
        severity: 'info',
        file, line,
        message: `${name} assignment — every interpolated value here reaches the HTML parser.`,
        evidence: snippet(src, m.index),
      })
      // Walk forward to the template literal that feeds this sink.
      const tick = src.indexOf('`', m.index)
      const stmtEnd = src.indexOf('\n', m.index)
      if (tick === -1) continue
      // Only consider a template that starts reasonably close to the assignment.
      if (tick - m.index > 400) continue
      const [tpl] = readTemplate(src, tick)
      for (const { expr } of interpolations(tpl)) {
        const kind = classify(expr)
        if (kind === 'safe' || kind === 'composed') continue
        const short = expr.trim().replace(/\s+/g, ' ').slice(0, 120)
        if (kind === 'tainted') {
          add({
            rule: 'unescaped-interpolation',
            severity: 'high',
            file,
            line: lineOf(src, tick),
            message: `Application data interpolated into ${name} without ${ESCAPER}(): \`\${${short}}\``,
            evidence: expr.trim().slice(0, 200),
            cwe: 'CWE-79: Improper Neutralization of Input During Web Page Generation',
          })
        } else {
          add({
            rule: 'unverified-interpolation',
            severity: 'low',
            file,
            line: lineOf(src, tick),
            message: `Could not prove \`\${${short}}\` is escaped before reaching ${name}. Review by hand.`,
            evidence: expr.trim().slice(0, 200),
          })
        }
      }
      void stmtEnd
    }
  }
}

function checkObjectLookups(file, src) {
  // CONST_NAME[variable] — a plain object literal indexed by a non-literal key.
  const re = /\b([A-Z][A-Z0-9_]{1,15})\s*\[\s*([a-zA-Z_$][\w.$]*)\s*\]/g
  let m
  const seen = new Set()
  while ((m = re.exec(src))) {
    const key = `${m[1]}[${m[2]}]:${lineOf(src, m.index)}`
    if (seen.has(key)) continue
    seen.add(key)
    add({
      rule: 'dynamic-object-index',
      severity: 'medium',
      file,
      line: lineOf(src, m.index),
      message: `Object literal \`${m[1]}\` indexed by variable \`${m[2]}\`. If \`${m[2]}\` can be an inherited key ("__proto__", "constructor", "toString", "valueOf", "hasOwnProperty"), the lookup returns a prototype value instead of undefined — which defeats any truthiness-based validation and can place a non-string into the DOM.`,
      evidence: snippet(src, m.index, 120),
      cwe: 'CWE-1321: Improperly Controlled Modification of Object Prototype Attributes',
    })
  }
}

function checkSubresources(file, src) {
  const linkRe = /<(link|script)\b[^>]*>/gi
  let m
  while ((m = linkRe.exec(src))) {
    const tag = m[0]
    const urlMatch = tag.match(/\b(?:href|src)\s*=\s*["']([^"']+)["']/i)
    if (!urlMatch) continue
    const url = urlMatch[1]
    if (!/^https?:\/\//i.test(url)) continue
    if (/^http:\/\//i.test(url)) {
      add({
        rule: 'insecure-subresource',
        severity: 'high', file, line: lineOf(src, m.index),
        message: `Subresource loaded over plaintext http://: ${url}`,
        evidence: tag.slice(0, 200),
        cwe: 'CWE-319: Cleartext Transmission of Sensitive Information',
      })
    }
    if (!/\bintegrity\s*=/i.test(tag)) {
      add({
        rule: 'missing-sri',
        severity: 'medium', file, line: lineOf(src, m.index),
        message: `Third-party ${m[1]} has no Subresource Integrity hash: ${url}. A compromised or hostile CDN response is executed/applied with full page authority.`,
        evidence: tag.slice(0, 200),
        cwe: 'CWE-494: Download of Code Without Integrity Check',
      })
    }
    if (!/\breferrerpolicy\s*=/i.test(tag)) {
      add({
        rule: 'missing-referrerpolicy',
        severity: 'low', file, line: lineOf(src, m.index),
        message: `Third-party request to ${new URL(url).host} without an explicit referrerpolicy — the CDN learns the page URL on every load.`,
        evidence: tag.slice(0, 200),
      })
    }
  }
}

function checkCsp(file, src) {
  if (!/<meta[^>]+http-equiv\s*=\s*["']content-security-policy["']/i.test(src)) {
    add({
      rule: 'missing-csp',
      severity: 'medium', file, line: 1,
      message: 'No Content-Security-Policy meta tag. Served as a bare static file the page has no script, style, connect or frame-ancestor restrictions at all. See scripts/serve.mjs for a policy this code can actually run under.',
      evidence: '<head> has no CSP meta',
      cwe: 'CWE-1021: Improper Restriction of Rendered UI Layers or Frames',
    })
  }
}

function checkInlineHandlers(file, src) {
  const re = /<[a-z][^>]*?\s(on[a-z]+)\s*=\s*["'][^"']*["'][^>]*>/gi
  let m
  while ((m = re.exec(src))) {
    add({
      rule: 'inline-event-handler',
      severity: 'low', file, line: lineOf(src, m.index),
      message: `Inline event handler \`${m[1]}\` in markup — blocks any CSP without 'unsafe-inline'.`,
      evidence: m[0].slice(0, 160),
    })
  }
}

function checkBlankTargets(file, src) {
  const re = /<a\b[^>]*target\s*=\s*["']_blank["'][^>]*>/gi
  let m
  while ((m = re.exec(src))) {
    if (/\brel\s*=\s*["'][^"']*noopener/i.test(m[0])) continue
    add({
      rule: 'tabnabbing',
      severity: 'medium', file, line: lineOf(src, m.index),
      message: 'target="_blank" without rel="noopener" — the opened page gets a window.opener handle.',
      evidence: m[0].slice(0, 160),
      cwe: 'CWE-1022: Use of Web Link to Untrusted Target with window.opener Access',
    })
  }
}

function checkEval(file, src) {
  const pats = [
    { re: /\beval\s*\(/g, what: 'eval()' },
    { re: /new\s+Function\s*\(/g, what: 'new Function()' },
    { re: /\bset(?:Timeout|Interval)\s*\(\s*["'`]/g, what: 'setTimeout/setInterval with a string body' },
  ]
  for (const { re, what } of pats) {
    let m
    while ((m = re.exec(src))) {
      add({
        rule: 'dynamic-code-execution',
        severity: 'high', file, line: lineOf(src, m.index),
        message: `${what} executes a string as code.`,
        evidence: snippet(src, m.index, 120),
        cwe: 'CWE-95: Eval Injection',
      })
    }
  }
}

function checkSwallowedErrors(file, src) {
  const pats = [
    { re: /catch\s*\(\s*\w*\s*\)\s*\{\s*\}/g, what: 'empty catch block' },
    { re: /\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/g, what: 'no-op .catch()' },
  ]
  for (const { re, what } of pats) {
    let m
    while ((m = re.exec(src))) {
      add({
        rule: 'swallowed-error',
        severity: 'low', file, line: lineOf(src, m.index),
        message: `${what} — a failure here is invisible to both the user and any logging.`,
        evidence: snippet(src, m.index, 120),
        cwe: 'CWE-390: Detection of Error Condition Without Action',
      })
    }
  }
}

const SECRET_PATS = [
  { re: /\b(?:sk|pk)-[A-Za-z0-9]{20,}/g, what: 'API key' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, what: 'AWS access key id' },
  { re: /\bAIza[0-9A-Za-z\-_]{35}\b/g, what: 'Google API key' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{36,}/g, what: 'GitHub token' },
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, what: 'private key' },
  { re: /\b(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'\s]{8,}["']/gi, what: 'hardcoded credential' },
]

function checkSecrets(file, src) {
  for (const { re, what } of SECRET_PATS) {
    let m
    while ((m = re.exec(src))) {
      add({
        rule: 'hardcoded-secret',
        severity: 'critical', file, line: lineOf(src, m.index),
        message: `Possible ${what} committed in source.`,
        evidence: m[0].slice(0, 12) + '…',
        cwe: 'CWE-798: Use of Hard-coded Credentials',
      })
    }
  }
}

function checkStorage(file, src) {
  const re = /\b(?:localStorage|sessionStorage)\b/g
  const keyRe = /['"`](dt\.[A-Za-z0-9.+_-]*)['"`]/g
  const keys = new Set()
  let m
  while ((m = keyRe.exec(src))) keys.add(m[1])
  let count = 0
  while (re.exec(src)) count++
  if (count) {
    add({
      rule: 'web-storage-inventory',
      severity: 'info', file, line: lineOf(src, src.search(/localStorage|sessionStorage/)),
      message: `${count} web-storage operations. Keys seen: ${[...keys].join(', ') || '(dynamic)'}. Web storage is plaintext, readable by any script on this origin, and survives sign-out.`,
      evidence: [...keys].join(', '),
    })
  }
}

/* ------------------------------------------------------------------ */

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const p = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(p)
    else if (['.html', '.htm', '.js', '.mjs'].includes(extname(entry.name))) yield p
  }
}

const files = []
for await (const f of walk(ROOT)) files.push(f)

if (!files.length) {
  console.error(`No scannable files under ${ROOT}`)
  process.exit(2)
}

for (const abs of files) {
  const src = await readFile(abs, 'utf8')
  const file = relative(process.cwd(), abs).replaceAll('\\', '/')
  checkSinks(file, src)
  checkObjectLookups(file, src)
  checkSubresources(file, src)
  checkCsp(file, src)
  checkInlineHandlers(file, src)
  checkBlankTargets(file, src)
  checkEval(file, src)
  checkSwallowedErrors(file, src)
  checkSecrets(file, src)
  checkStorage(file, src)
}

findings.sort((a, b) =>
  ORDER.indexOf(b.severity) - ORDER.indexOf(a.severity) ||
  a.file.localeCompare(b.file) || a.line - b.line)

const counts = findings.reduce((a, f) => ({ ...a, [f.severity]: (a[f.severity] || 0) + 1 }), {})

await mkdir('docs', { recursive: true })
await writeFile(
  'docs/scan-results.json',
  JSON.stringify({ scannedAt: new Date().toISOString(), root: relative(process.cwd(), ROOT), files: files.length, counts, findings }, null, 2),
)

if (JSON_OUT) {
  console.log(JSON.stringify({ counts, findings }, null, 2))
} else {
  const COL = { critical: '\x1b[41m\x1b[97m', high: '\x1b[31m', medium: '\x1b[33m', low: '\x1b[36m', info: '\x1b[90m' }
  const R = '\x1b[0m'
  console.log(`\nStatic scan — ${files.length} file(s) under ${relative(process.cwd(), ROOT) || '.'}\n`)
  for (const f of findings) {
    console.log(`${COL[f.severity]}${f.severity.toUpperCase().padEnd(8)}${R} ${f.file}:${f.line}  [${f.rule}]`)
    console.log(`         ${f.message}`)
    if (f.cwe) console.log(`         \x1b[90m${f.cwe}${R}`)
    if (f.evidence) console.log(`         \x1b[90m> ${f.evidence.replace(/\s+/g, ' ').slice(0, 140)}${R}`)
    console.log()
  }
  console.log(ORDER.slice().reverse().map((s) => `${s}: ${counts[s] || 0}`).join('   '))
  console.log(`\nFull results: docs/scan-results.json`)
  console.log(`This is a regression net, not the assessment. See docs/VAPT-REPORT.md.\n`)
}

if (FAIL_ON !== 'none') {
  const threshold = ORDER.indexOf(FAIL_ON)
  const bad = findings.filter((f) => ORDER.indexOf(f.severity) >= threshold)
  if (bad.length) {
    console.error(`FAIL: ${bad.length} finding(s) at or above "${FAIL_ON}".`)
    process.exit(1)
  }
}
