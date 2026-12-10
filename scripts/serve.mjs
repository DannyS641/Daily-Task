#!/usr/bin/env node
/**
 * Hardened static dev server for the Daily tasks app.
 *
 * Why this exists: the app ships as a single HTML file with inline <style> and inline
 * <script>, and it builds DOM with innerHTML. That combination decides what a Content-
 * Security-Policy can look like. This server lets you serve the app under three different
 * CSP postures so you can see, concretely, which one the code can actually live with.
 *
 *   node scripts/serve.mjs                      # compat CSP (works today)
 *   node scripts/serve.mjs --csp report-only    # strict CSP, violations logged, page still works
 *   node scripts/serve.mjs --csp strict         # strict CSP enforced (expect breakage -> that's the point)
 *   node scripts/serve.mjs --csp off --port 8080
 *
 * Violation reports are POSTed to /__csp-report and printed to the console.
 */

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback
}

const PORT = Number(flag('port', 4173))
const HOST = flag('host', '127.0.0.1')
const CSP_MODE = flag('csp', 'compat') // compat | strict | report-only | off
const ROOT = resolve(process.cwd(), flag('root', 'src'))

const FONTS_CSS = 'https://fonts.googleapis.com'
const FONTS_FILES = 'https://fonts.gstatic.com'

/**
 * compat: what the app needs TODAY, unmodified. Note the two 'unsafe-inline' grants —
 *         they are the direct cost of inline <style>/<script> and innerHTML templating.
 * strict: what it should become once inline code is externalised and hashed/nonced.
 */
const POLICIES = {
  compat: [
    `default-src 'none'`,
    `script-src 'self' 'unsafe-inline'`,
    `style-src 'self' 'unsafe-inline' ${FONTS_CSS}`,
    `font-src ${FONTS_FILES}`,
    `img-src 'self' data:`,
    `connect-src 'self'`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `frame-ancestors 'none'`,
    `object-src 'none'`,
    `report-uri /__csp-report`,
  ].join('; '),
  strict: [
    `default-src 'none'`,
    `script-src 'self'`,
    `style-src 'self'`,
    `font-src 'self'`,
    `img-src 'self' data:`,
    `connect-src 'self'`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `frame-ancestors 'none'`,
    `object-src 'none'`,
    `require-trusted-types-for 'script'`,
    `report-uri /__csp-report`,
  ].join('; '),
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

function securityHeaders() {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    // The app needs none of these. Deny them all so a future regression cannot quietly add one.
    'Permissions-Policy': [
      'accelerometer=()', 'camera=()', 'geolocation=()', 'gyroscope=()',
      'magnetometer=()', 'microphone=()', 'payment=()', 'usb=()',
      'interest-cohort=()',
    ].join(', '),
    'Cache-Control': 'no-store',
  }
  if (CSP_MODE === 'strict') h['Content-Security-Policy'] = POLICIES.strict
  else if (CSP_MODE === 'compat') h['Content-Security-Policy'] = POLICIES.compat
  else if (CSP_MODE === 'report-only') h['Content-Security-Policy-Report-Only'] = POLICIES.strict
  return h
}

/** Resolve a URL path to a file inside ROOT, refusing anything that escapes it. */
async function resolveSafe(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0])
  const rel = normalize(decoded).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '')
  const target = resolve(ROOT, rel)
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null
  try {
    const s = await stat(target)
    if (s.isDirectory()) return resolveSafe(join(rel, 'index.html'))
    return target
  } catch {
    return null
  }
}

const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__csp-report')) {
    let body = ''
    req.on('data', (c) => { body += c; if (body.length > 64_000) req.destroy() })
    req.on('end', () => {
      console.error('\n[CSP VIOLATION]', body.slice(0, 2000), '\n')
      res.writeHead(204).end()
    })
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', ...securityHeaders() }).end()
    return
  }

  const file = await resolveSafe(req.url === '/' ? '/index.html' : req.url)
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() })
      .end('404 Not Found')
    return
  }

  try {
    const buf = await readFile(file)
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': buf.length,
      ...securityHeaders(),
    })
    res.end(req.method === 'HEAD' ? undefined : buf)
  } catch (err) {
    console.error(err)
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() })
      .end('500 Internal Server Error')
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Daily tasks  ->  http://${HOST}:${PORT}/`)
  console.log(`  root : ${ROOT}`)
  console.log(`  CSP  : ${CSP_MODE}`)
  if (CSP_MODE === 'report-only' || CSP_MODE === 'strict') {
    console.log('  violations will be printed below as the page loads')
  }
})
