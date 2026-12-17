import { describe, expect, it } from 'vitest'
import { safeInternalPath } from '../lib/domain/url'

/**
 * These are regression tests for a real bypass, not hypotheticals.
 *
 * The previous guard tested `startsWith('//')` and `startsWith('/\\')`. Every case in the
 * "escapes the origin" block below defeated it, because browsers strip tab/LF/CR from a URL
 * before resolving it — so the string handed to the guard and the string the browser acts on
 * are not the same string.
 */

/** What a browser actually navigates to, given a Location header value. */
function browserWouldLandOn(location: string): string {
  const stripped = location.replace(/[\t\n\r]/g, '')
  try {
    return new URL(stripped, 'https://daily.example').origin
  } catch {
    return 'invalid'
  }
}

describe('safeInternalPath', () => {
  describe('escapes the origin — all must be rejected', () => {
    const hostile = [
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      '/\r/evil.example',
      '/\t\\evil.example',
      '/.//evil.example',
      '/..//evil.example',
      'https://evil.example',
      'http://evil.example',
      '//evil.example/path?a=b',
      '/\u0000//evil.example',
    ]

    for (const value of hostile) {
      it(`rejects ${JSON.stringify(value)}`, () => {
        expect(safeInternalPath(value)).toBe('/')
      })
    }

    it('names exactly which values a browser would carry off-origin', () => {
      // Proves the test set is meaningful rather than padded. Nine of the twelve, handed to a
      // browser verbatim as a Location header, navigate to another site.
      const escaping = hostile.filter((v) => browserWouldLandOn(v) !== 'https://daily.example')
      expect(escaping.sort()).toEqual(
        [
          '//evil.example',
          '//evil.example/path?a=b',
          '/\\evil.example',
          '/\t/evil.example',
          '/\t\\evil.example',
          '/\n/evil.example',
          '/\r/evil.example',
          'http://evil.example',
          'https://evil.example',
        ].sort(),
      )
    })

    it('the remaining three are dangerous on the way out, not on the way in', () => {
      /*
       * `/.//evil.example`, `/..//evil.example` and the NUL case do not themselves leave the
       * origin. They are rejected because URL normalisation turns them into a pathname that
       * *starts with* `//` — so returning them would hand the next consumer a protocol-relative
       * value and reintroduce the bug one hop later. This is the case PUSH-9 found in the
       * service worker's own copy of this guard.
       */
      expect(new URL('/.//evil.example', 'https://daily.example').pathname).toBe('//evil.example')
      expect(safeInternalPath('/.//evil.example')).toBe('/')
      expect(safeInternalPath('/..//evil.example')).toBe('/')
      expect(safeInternalPath('/\u0000//evil.example')).toBe('/')
    })

    it('the old prefix-only guard let the control-character cases through', () => {
      const oldGuard = (n: string) =>
        !n.startsWith('/') || n.startsWith('//') || n.startsWith('/\\') ? '/' : n
      expect(oldGuard('/\t/evil.example')).toBe('/\t/evil.example')
      expect(browserWouldLandOn('/\t/evil.example')).toBe('https://evil.example')
      // And the replacement closes it.
      expect(safeInternalPath('/\t/evil.example')).toBe('/')
    })
  })

  describe('legitimate internal paths — all must survive', () => {
    it('keeps a plain path', () => {
      expect(safeInternalPath('/')).toBe('/')
      expect(safeInternalPath('/settings')).toBe('/settings')
    })

    it('keeps the query string, which is where the viewed day lives', () => {
      expect(safeInternalPath('/?d=2026-12-11')).toBe('/?d=2026-12-11')
      expect(safeInternalPath('/update-password?x=1&y=2')).toBe('/update-password?x=1&y=2')
    })

    it('keeps a fragment', () => {
      expect(safeInternalPath('/page#section')).toBe('/page#section')
    })

    it('normalises traversal that stays inside the origin', () => {
      expect(safeInternalPath('/a/../b')).toBe('/b')
    })
  })

  describe('non-paths fall back', () => {
    it('rejects values that are not strings', () => {
      expect(safeInternalPath(null)).toBe('/')
      expect(safeInternalPath(undefined)).toBe('/')
      expect(safeInternalPath(42)).toBe('/')
      expect(safeInternalPath(['/ok'])).toBe('/')
    })

    it('rejects the empty string and relative paths', () => {
      expect(safeInternalPath('')).toBe('/')
      expect(safeInternalPath('settings')).toBe('/')
      expect(safeInternalPath('../up')).toBe('/')
    })

    it('honours a custom fallback', () => {
      expect(safeInternalPath('//evil.example', '/sign-in')).toBe('/sign-in')
    })
  })
})
