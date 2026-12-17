import type { Metadata } from 'next'
import Link from 'next/link'
import { SsoForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Single sign-on' }

export default function SsoPage() {
  return (
    <>
      <h1 tabIndex={-1}>Single sign-on</h1>
      <p className="sub">
        Enter your work email and we’ll take you to your organisation’s sign-in page.
      </p>
      <SsoForm />
      <p className="swap">
        <Link href="/sign-in">Back to sign in</Link>
      </p>
    </>
  )
}
