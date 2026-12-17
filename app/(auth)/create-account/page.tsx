import type { Metadata } from 'next'
import Link from 'next/link'
import { enabledProviders } from '@/lib/env'
import { ProviderButtons } from '@/components/auth/providers'
import { CreateAccountForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Create your account' }

export default function CreateAccountPage() {
  const providers = enabledProviders()
  const anyProvider = providers.google || providers.azure

  return (
    <>
      <h1 tabIndex={-1}>Create your account</h1>
      <p className="sub">
        {anyProvider
          ? 'Sign up with an account you already use, or with your email.'
          : 'Sign up with your email address.'}
      </p>

      <ProviderButtons mode="sign-up" enabled={providers} />
      {anyProvider ? <div className="or">or create one with email</div> : null}

      <CreateAccountForm />

      <p className="swap">
        Already have an account? <Link href="/sign-in">Sign in</Link>
      </p>
    </>
  )
}
