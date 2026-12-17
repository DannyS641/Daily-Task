import { NextResponse, type NextRequest } from 'next/server'
import { safeInternalPath } from '@/lib/domain/url'
import { createClient } from '@/lib/supabase/server'

/**
 * OAuth / SSO landing point.
 *
 * The provider sends the browser here with a one-time `code`. Exchanging it for a session is the
 * only thing that happens: no user input from this request is trusted beyond the code itself and
 * a same-site `next` path.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  // Providers report refusals here too (user cancelled, admin consent withheld, and so on).
  const providerError = searchParams.get('error_description') ?? searchParams.get('error')
  if (providerError) {
    const url = new URL('/auth/auth-error', origin)
    url.searchParams.set('reason', providerError.slice(0, 200))
    return NextResponse.redirect(url)
  }

  if (!code) {
    return NextResponse.redirect(new URL('/auth/auth-error?reason=missing-code', origin))
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)

  if (error) {
    const url = new URL('/auth/auth-error', origin)
    url.searchParams.set('reason', 'exchange-failed')
    return NextResponse.redirect(url)
  }

  // Same rule as everywhere else: a redirect target from the query string is a path on this site
  // or it is discarded. Anything else makes this an open redirect behind a trusted domain.
  // Same guard as the sign-in action, from the same module — this used to be a second,
  // independently-written copy of the test, with the same control-character hole.
  const next = safeInternalPath(searchParams.get('next'))

  return NextResponse.redirect(new URL(next, origin))
}
