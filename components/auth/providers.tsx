'use client'

import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { type AuthState, oauthSignInAction } from '@/lib/actions/auth'
import { GoogleIcon, MicrosoftIcon } from '@/components/icons'

/**
 * OAuth buttons.
 *
 * Each is its own <form> posting to a server action, so the provider redirect is issued by the
 * server rather than assembled in the browser. The mockup's Apple button is not here: it needs a
 * paid Apple Developer account and a client secret that has to be re-minted every six months, so
 * shipping a button that cannot work would be worse than not shipping it.
 */

function ProviderButton({
  provider,
  next,
  children,
  hint,
  icon,
}: {
  provider: 'google' | 'azure'
  next: string
  children: React.ReactNode
  hint?: string
  icon: React.ReactNode
}) {
  // useActionState rather than a bare form action, so a provider that is misconfigured reports
  // why instead of silently doing nothing when the redirect never happens.
  const [state, action] = useActionState(oauthSignInAction, {} as AuthState)

  return (
    <form action={action}>
      <input type="hidden" name="provider" value={provider} />
      <input type="hidden" name="next" value={next} />
      <Inner hint={hint} icon={icon}>
        {children}
      </Inner>
      {state?.error ? (
        <p className="err" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}

function Inner({
  children,
  hint,
  icon,
}: {
  children: React.ReactNode
  hint?: string
  icon: React.ReactNode
}) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} aria-busy={pending}>
      {icon}
      {pending ? 'Redirecting…' : children}
      {hint && !pending ? <small>{hint}</small> : null}
    </button>
  )
}

export function ProviderButtons({
  next = '/',
  mode = 'sign-in',
  enabled,
}: {
  next?: string
  mode?: 'sign-in' | 'sign-up'
  enabled: { google: boolean; azure: boolean }
}) {
  const verb = mode === 'sign-up' ? 'Sign up with' : 'Continue with'

  if (!enabled.google && !enabled.azure) return null

  return (
    <div className="prov">
      {enabled.azure ? (
        <ProviderButton provider="azure" next={next} hint="Work or school" icon={<MicrosoftIcon />}>
          {verb} Microsoft
        </ProviderButton>
      ) : null}
      {enabled.google ? (
        <ProviderButton provider="google" next={next} icon={<GoogleIcon />}>
          {verb} Google
        </ProviderButton>
      ) : null}
    </div>
  )
}
