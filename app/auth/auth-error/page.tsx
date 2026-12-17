import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Sign-in problem' }

/**
 * Reasons are mapped to fixed text rather than echoed.
 *
 * `reason` arrives in the query string, so rendering it verbatim would put attacker-controlled
 * text on our own page under our own branding — the raw material for a convincing phishing
 * message ("Your session was flagged, call this number"). React would escape the markup, but
 * escaping stops script, not social engineering.
 */
const MESSAGES: Record<string, { title: string; body: string }> = {
  expired: {
    title: 'That link has expired',
    body: 'Email links are good for one hour and can only be used once. Request a fresh one.',
  },
  'bad-link': {
    title: 'That link is not valid',
    body: 'It may have been cut short by your email client. Try requesting a new one.',
  },
  'missing-code': {
    title: 'Sign-in did not complete',
    body: 'The provider sent you back without a sign-in code. Start again.',
  },
  'exchange-failed': {
    title: 'Sign-in did not complete',
    body: 'We could not finish the exchange with your provider. Start again.',
  },
  'verify-failed': {
    title: 'We could not verify that link',
    body: 'It may already have been used. Request a new one.',
  },
  access_denied: {
    title: 'Sign-in was cancelled',
    body: 'You, or your organisation’s policy, declined the request.',
  },
}

const FALLBACK = {
  title: 'Sign-in did not complete',
  body: 'Something went wrong on the way back from your sign-in provider.',
}

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>
}) {
  const { reason } = await searchParams
  const key = (reason ?? '').toLowerCase()
  const match =
    MESSAGES[key] ??
    (key.includes('access_denied') || key.includes('cancel') ? MESSAGES.access_denied : undefined) ??
    FALLBACK

  return (
    <>
      <h1 tabIndex={-1}>{match.title}</h1>
      <p className="sub">{match.body}</p>
      <Link className="btn pri wide" href="/sign-in">
        Back to sign in
      </Link>
      <p className="swap">
        <Link href="/reset-password">Send a new reset link</Link>
      </p>
    </>
  )
}
