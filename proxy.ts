import { type NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { clientEnv, isConfigured } from '@/lib/env'

/**
 * Runs on every request (the Next.js 16 "proxy" convention, formerly middleware). Two jobs:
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
  '/setup',
  '/sign-in',
  '/create-account',
  '/confirm-email',
  '/reset-password',
  '/update-password',
  '/sso',
  '/auth/callback',
  '/auth/confirm',
  '/auth/auth-error',

  /*
   * The social preview image.
   *
   * It is linked from the og:image of every page, and the clients that fetch it — Slack,
   * WhatsApp, iMessage, Teams — arrive with no cookies, by definition. Behind the session check
   * it answered them with a 307 to /sign-in, so the card never rendered. It is also the one
   * route where that is safe: the image is generated from two constant strings and reveals
   * nothing about any account.
   */
  '/opengraph-image',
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
    'style-src': ["'self'", "'unsafe-inline'"],
    'font-src': ["'self'"],

    'img-src': ["'self'", 'data:', 'blob:'],

    // Supabase REST, auth and realtime. Nothing else may be contacted. Before the project is
    // configured the URL is empty, and an empty entry here would emit a stray separator, so it is
    // spread in only when there is something to allow.
    'connect-src': [
      "'self'",
      ...(clientEnv.NEXT_PUBLIC_SUPABASE_URL
        ? [
            clientEnv.NEXT_PUBLIC_SUPABASE_URL,
            clientEnv.NEXT_PUBLIC_SUPABASE_URL.replace(/^https:/, 'wss:'),
          ]
        : []),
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

export async function proxy(request: NextRequest) {
  const isDev = process.env.NODE_ENV !== 'production'
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = buildCsp(nonce, isDev)

  // Forward the nonce to the render pass so Next.js can stamp it onto its own script tags.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('content-security-policy', csp)

  let response = NextResponse.next({ request: { headers: requestHeaders } })

  /*
   * Nothing works without a Supabase project, and creating a client with an empty URL throws.
   * Rather than let every route 500 on a fresh checkout, send the person to /setup, which lists
   * exactly which variables are missing. /setup itself is let through so this does not loop.
   */
  if (!isConfigured) {
    if (request.nextUrl.pathname === '/setup') {
      const pass = NextResponse.next({ request: { headers: requestHeaders } })
      pass.headers.set('Content-Security-Policy', csp)
      pass.headers.set('x-nonce', nonce)
      return pass
    }
    const url = request.nextUrl.clone()
    url.pathname = '/setup'
    url.search = ''
    return NextResponse.redirect(url)
  }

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

  /*
   * Carry the refreshed session cookies onto whatever response we return.
   *
   * `response` is reassigned by the setAll callback above when Supabase rotates the token. The
   * redirects below build a *different* response, so without this they drop the rotated cookies
   * and the browser keeps presenting the old ones — a refresh loop that logs the user out on the
   * next expiry. Any response this function returns has to inherit them.
   */
  const withSession = (target: NextResponse) => {
    for (const cookie of response.cookies.getAll()) target.cookies.set(cookie)
    target.headers.set('Content-Security-Policy', csp)
    target.headers.set('x-nonce', nonce)
    return target
  }

  /*
   * API routes are never redirected.
   *
   * Redirecting them was a real outage: /api/cron/reminders authenticates with a Bearer token and
   * carries no session, so the signed-out branch below bounced the scheduler to /sign-in and the
   * entire reminder feature silently never ran. A 307 to an HTML page is also the wrong answer to
   * give any programmatic caller. Every route under /api does its own authorisation — the push
   * routes call getUser(), the scheduler checks the shared secret — so the proxy's job here is
   * session refresh and headers, nothing else.
   */
  if (pathname.startsWith('/api/')) {
    return withSession(response)
  }

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    // Remember where they were headed, but only as a path — never echo back a full URL, or this
    // becomes an open redirect.
    url.searchParams.set('next', pathname)
    return withSession(NextResponse.redirect(url))
  }

  /*
   * A signed-in user has no business on the sign-in or sign-up pages, so bounce them home.
   *
   * /update-password is the exception that matters: the recovery link creates a real session and
   * *then* sends the user there to choose a new password. Treating that session as "already
   * signed in, go home" made password recovery impossible to complete — the user landed on the
   * day view with their old password still in force and no error anywhere.
   */
  const SIGNED_IN_MAY_VISIT = ['/update-password']
  if (
    user &&
    isPublic(pathname) &&
    !pathname.startsWith('/auth/') &&
    !SIGNED_IN_MAY_VISIT.includes(pathname)
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    url.search = ''
    return withSession(NextResponse.redirect(url))
  }

  return withSession(response)
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and the service worker. The service worker is excluded
     * deliberately: it must be fetchable without a session, or a signed-out browser cannot update
     * it, and it carries its own cache headers from next.config.ts.
     */
    /*
     * No `missing` conditions. The usual recipe excludes requests carrying
     * `next-router-prefetch` or `purpose: prefetch`, but those are plain request headers that
     * any client can set — which makes the whole proxy, and with it the Content-Security-Policy
     * and the session refresh, opt-out by header. Running on prefetches is cheap; being
     * skippable is not.
     */
    '/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|icons/).*)',
  ],
}
