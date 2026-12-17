import type { Metadata } from 'next'
import Link from 'next/link'
import { safeInternalPath } from '@/lib/domain/url'
import { enabledProviders } from '@/lib/env'
import { ProviderButtons } from '@/components/auth/providers'
import { SignInForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Sign in' }

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const sp = await searchParams
  // Imported from the pure module, not from the 'use server' one: anything exported there
  // becomes a callable server-action endpoint, and a string sanitiser is not an HTTP route.
  const next = safeInternalPath(sp.next)
  const providers = enabledProviders()
  const anyProvider = providers.google || providers.azure

  return (
    <>
      {/* tabIndex -1 so the router can move focus here on navigation without putting the heading
          into the tab order. */}
      <h1 tabIndex={-1}>Sign in</h1>
      <p className="sub">
        {anyProvider
          ? 'Welcome back. Choose how you’d like to sign in.'
          : 'Welcome back. Sign in with your email and password.'}
      </p>

      <ProviderButtons next={next} mode="sign-in" enabled={providers} />
      {anyProvider ? <div className="or">or sign in with email</div> : null}

      <SignInForm next={next} />

      <p className="alt">
        <Link href="/sso">Sign in with single sign-on (SSO)</Link>
      </p>
      <p className="swap">
        New to Daily tasks? <Link href="/create-account">Create an account</Link>
      </p>
    </>
  )
}
