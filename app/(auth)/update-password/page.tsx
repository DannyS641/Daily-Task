import type { Metadata } from 'next'
import { UpdatePasswordForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Set a new password' }

/**
 * Reached from a password-recovery link, which has already exchanged its code for a session by
 * the time this renders. The action re-checks that a session exists rather than trusting the
 * route: without that check, a direct visit would submit a password change against nobody and
 * report success.
 */
export default function UpdatePasswordPage() {
  return (
    <>
      <h1 tabIndex={-1}>Set a new password</h1>
      <p className="sub">Choose a password you don’t use anywhere else.</p>
      <UpdatePasswordForm />
    </>
  )
}
