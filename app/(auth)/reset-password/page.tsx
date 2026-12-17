import type { Metadata } from 'next'
import Link from 'next/link'
import { ResetForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Reset your password' }

export default function ResetPasswordPage() {
  return (
    <>
      <h1 tabIndex={-1}>Reset your password</h1>
      <p className="sub">
        Enter the email you use for Daily tasks and we’ll send you a link to set a new password.
      </p>
      <ResetForm />
      <p className="swap">
        <Link href="/sign-in">Back to sign in</Link>
      </p>
    </>
  )
}
