import type { NextConfig } from 'next'

/**
 * Response headers.
 *
 * v1 shipped with none of these: the audit's finding was that the only security headers in the
 * whole project lived in a local dev server that never ran in production. They belong on the real
 * responses, so they are declared here.
 *
 * Content-Security-Policy is NOT set here. It carries a per-request nonce so that the app can
 * drop 'unsafe-inline' for scripts, and a nonce cannot come from static config — proxy.ts
 * generates it and sets the header. Everything that is the same on every response is set here.
 */

const SECURITY_HEADERS = [
  // Stop the browser second-guessing Content-Type. Cheap, and closes off a family of
  // "upload a .txt that executes as script" problems.
  { key: 'X-Content-Type-Options', value: 'nosniff' },

  // Task titles can be sensitive. Send no referrer anywhere, including to the font CDN.
  { key: 'Referrer-Policy', value: 'no-referrer' },

  // Legacy partner to frame-ancestors in the CSP. Harmless to keep for older browsers.
  { key: 'X-Frame-Options', value: 'DENY' },

  // This app needs none of these capabilities. Denying them means a dependency that starts asking
  // for one fails loudly rather than silently prompting the user.
  {
    key: 'Permissions-Policy',
    value: [
      'accelerometer=()',
      'autoplay=()',
      'camera=()',
      'display-capture=()',
      'geolocation=()',
      'gyroscope=()',
      'magnetometer=()',
      'microphone=()',
      'payment=()',
      'usb=()',
    ].join(', '),
  },

  // Isolate the browsing context from anything it opens or that opens it.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },

  // HSTS. Only meaningful over HTTPS; browsers ignore it on plain http, so it is safe in dev.
  // No `preload` — that is a one-way commitment the owner should opt into deliberately.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
]

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Surface type failures at build time rather than shipping around them.
  // (Next 16 removed the `eslint` config key along with `next lint`; linting is a separate
  // `eslint .` step now, wired into `npm run verify`.)
  typescript: { ignoreBuildErrors: false },

  // Do not advertise the framework version to scanners.
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
      {
        // The service worker must not be cached aggressively, or a reminder fix can take a day to
        // reach users. It also must be served from the root scope to control the whole origin.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ]
  },
}

export default nextConfig
