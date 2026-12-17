/**
 * The one place that decides whether a redirect target is safe.
 *
 * `?next=` is attacker-controlled: it arrives in a link, survives the sign-in round trip, and
 * ends up in a `Location` header. Accepting it unchecked turns the sign-in page into an open
 * redirect — a link to our own domain that lands the user on someone else's, which is the shape
 * a credible phishing flow needs.
 *
 * The check lived in three places (the sign-in action, the OAuth callback, the service worker),
 * each a slightly different hand-rolled prefix test, and all three had the same hole. One
 * implementation, used everywhere, is the actual fix; the specific hole below is a symptom.
 *
 * ## Why prefix tests are not enough
 *
 * Browsers strip tab (U+0009), LF (U+000A) and CR (U+000D) from a URL *before* resolving it.
 * So `/\t/evil.com` passes any `startsWith('//')` test — the string does not start with `//` —
 * and the browser then removes the tab and navigates to `//evil.com`, which is protocol-relative
 * and leaves the origin. Verified behaviour, not theory:
 *
 *     new URL('/\t/evil.com'.replace(/[\t\n\r]/g, ''), 'https://daily.example').origin
 *     // => 'https://evil.com'
 *
 * Rather than strip the characters and hope the list is complete, anything carrying a control
 * character is rejected outright. No path this application generates contains one.
 */

/**
 * A base that no relative path can navigate to, so any value that escapes the origin is visible
 * as a changed `origin`. `.invalid` is reserved by RFC 2606 and can never resolve.
 */
const SENTINEL = 'https://internal.invalid'

/**
 * Narrow an untrusted value to a path on this site, or fall back.
 *
 * Returns a path beginning with a single `/`, never an absolute URL and never something a
 * browser would resolve against another origin.
 */
export function safeInternalPath(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value === '') return fallback

  // Control characters: either the browser strips them (changing what it navigates to) or they
  // are header-injection material. Neither belongs in a path we generated.
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback

  if (!value.startsWith('/')) return fallback

  // `//host` and `/\host` are both protocol-relative. Rejected before parsing, because a parser
  // will happily normalise them into something that looks fine.
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback

  let parsed: URL
  try {
    parsed = new URL(value, SENTINEL)
  } catch {
    return fallback
  }

  // Did resolving it leave the origin? `/..%2F..%2Fevil` and friends are caught here.
  if (parsed.origin !== SENTINEL) return fallback

  const result = `${parsed.pathname}${parsed.search}${parsed.hash}`

  // Re-assert after normalisation. `/.//evil.com` parses with an origin of SENTINEL but a
  // pathname of `//evil.com`, which would be protocol-relative all over again if handed back.
  if (!result.startsWith('/') || result.startsWith('//') || result.startsWith('/\\')) {
    return fallback
  }

  return result
}
