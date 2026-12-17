import { NextResponse, type NextRequest } from 'next/server'
import { safeInternalPath } from '@/lib/domain/url'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'

/**
 * Email link landing point: address confirmation and password recovery.
 *
 * Supabase sends `token_hash` and `type`. `type` is attacker-controlled like anything else in a
 * URL, so it is checked against a fixed list rather than passed straight through — verifyOtp
 * behaves differently per type, and letting a caller pick freely is not something to allow by
 * accident.
 */
const ALLOWED_TYPES = new Set<EmailOtpType>(['email', 'recovery', 'invite', 'email_change'])

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')

  if (!tokenHash || !type || !ALLOWED_TYPES.has(type as EmailOtpType)) {
    return NextResponse.redirect(new URL('/auth/auth-error?reason=bad-link', origin))
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({
    type: type as EmailOtpType,
    token_hash: tokenHash,
  })

  if (error) {
    // Expiry is the common case and deserves its own wording — "that link has expired" is
    // actionable, "something went wrong" is not.
    const reason = /expired/i.test(error.message) ? 'expired' : 'verify-failed'
    return NextResponse.redirect(new URL(`/auth/auth-error?reason=${reason}`, origin))
  }

  const raw = searchParams.get('next') ?? (type === 'recovery' ? '/update-password' : '/')
  const next = safeInternalPath(raw)

  return NextResponse.redirect(new URL(next, origin))
}
