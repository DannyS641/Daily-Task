import { type NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { clientEnv } from '@/lib/env'

/**
 * Runs on every request. Two jobs:
 *
 *  1. Refresh the Supabase session and write the rotated cookies onto the response. Server
 *     Components cannot set cookies, so without this the access token expires and the user is
 *     silently signed out mid-session.
 *
 *  2. Issue a per-request nonce and the Content-Security-Policy that uses it. v1 shipped no CSP
 *     at all; a nonce is what lets this one omit 'unsafe-inline' for scripts, which is the part
 *     that actually stops injected script from running.
 */

/** Paths that are reachable without a session. Everything else requires one. */
const PUBLIC_PATHS = [
  '/sign-in',
  '/create-account',
  '/reset-password',
  '/update-password',
  '/sso',
  '/auth/callback',
  '/auth/confirm',
  '/auth/auth-error',
]

const isPublic = (pathname: string) =>
  PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

function buildCsp(nonce: string, isDev: boolean): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],

    // The nonce authorises the handful of inline bootstrap scripts Next.js emits.
    // 'strict-dynamic' lets those load the rest of the chunks, so no host allowlist is needed.
    // React's dev build and the Fast Refresh client need eval; production does not get it.
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],

    // Styles still need 'unsafe-inline'. Next.js injects per-component <style> tags without a
    // nonce, and the app sets a handful of inline style attributes for the progress bar width.
    // This is a real, acknowledged weakening: CSS injection could be used to exfiltrate rendered
    // text via attribute selectors. It is the remaining gap in this policy.
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com'],

    'img-src': ["'self'", 'data:', 'blob:'],

    // Supabase REST, auth and realtime. Nothing else may be contacted.
    'connect-src': [
      "'self'",
      clientEnv.NEXT_PUBLIC_SUPABASE_URL,
      clientEnv.NEXT_PUBLIC_SUPABASE_URL.replace(/^https:/, 'wss:'),
      ...(isDev ? ['ws://localhost:*', 'http://localhost:*'] : []),
    ],

    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'"],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
  }

  const policy = Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ')

  // Upgrade mixed content in production only; on http://localhost it would break every request.
  return isDev ? policy : `${policy}; upgrade-insecure-requests`
}

export async function middleware(request: NextRequest) {
  const isDev = process.env.NODE_ENV !== 'production'
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = buildCsp(nonce, isDev)

  // Forward the nonce to the render pass so Next.js can stamp it onto its own script tags.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('content-security-policy', csp)

  let response = NextResponse.next({ request: { headers: requestHeaders } })

  const supabase = createServerClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value)
          }
          response = NextResponse.next({ request: { headers: requestHeaders } })
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options)
          }
        },
      },
    },
  )

  // getUser(), not getSession(): this validates the token with the auth server instead of
  // trusting the cookie, and it is also what triggers the refresh.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    // Remember where they were headed, but only as a path — never echo back a full URL, or this
    // becomes an open redirect.
    url.searchParams.set('next', pathname)
    return NextResponse.redirect(url)
  }

  if (user && isPublic(pathname) && !pathname.startsWith('/auth/')) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    url.search = ''
    return NextResponse.redirect(url)
  }

  response.headers.set('Content-Security-Policy', csp)
  response.headers.set('x-nonce', nonce)
  return response
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and the service worker. The service worker is excluded
     * deliberately: it must be fetchable without a session, or a signed-out browser cannot update
     * it, and it carries its own cache headers from next.config.ts.
     */
    {
      source: '/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
