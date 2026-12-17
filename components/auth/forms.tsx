'use client'

import { useActionState, useId, useState } from 'react'
import Link from 'next/link'
import {
  type AuthState,
  confirmEmailAction,
  requestResetAction,
  resendConfirmationAction,
  signInAction,
  signUpAction,
  ssoSignInAction,
  updatePasswordAction,
} from '@/lib/actions/auth'
import { Field, FormStatus, PasswordField, StrengthMeter, SubmitButton } from './fields'

const EMPTY: AuthState = {}

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInAction, EMPTY)

  return (
    <form className="af" action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        placeholder="name@company.com"
        error={state.fieldErrors?.email}
      />
      <PasswordField error={state.fieldErrors?.password} autoComplete="current-password" />
      <div className="arow">
        {/*
          "Keep me signed in" is not rendered. Supabase issues a refresh token and keeps the
          session alive regardless, so the checkbox in the mockup controlled nothing. A control
          that does not do what it says is worse than no control.
        */}
        <span />
        <Link href="/reset-password">Forgot password?</Link>
      </div>
      <FormStatus error={state.error} />
      <SubmitButton pending={pending}>Sign in</SubmitButton>
    </form>
  )
}

export function CreateAccountForm() {
  const [state, action, pending] = useActionState(signUpAction, EMPTY)
  const [password, setPassword] = useState('')
  const meterId = useId()

  return (
    <form className="af" action={action} noValidate>
      <Field
        label="Full name"
        name="name"
        autoComplete="name"
        placeholder="First and last name"
        error={state.fieldErrors?.name}
      />
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="name@company.com"
        error={state.fieldErrors?.email}
      />
      <PasswordField
        autoComplete="new-password"
        error={state.fieldErrors?.password}
        describedBy={meterId}
        onValueChange={setPassword}
      />
      <StrengthMeter value={password} id={meterId} />

      <label className="cb">
        <input type="checkbox" name="terms" aria-describedby={state.fieldErrors?.terms ? `${meterId}-terms` : undefined} />
        I agree to the terms of use and privacy policy.
      </label>
      {state.fieldErrors?.terms ? (
        <p className="err" id={`${meterId}-terms`}>
          {state.fieldErrors.terms}
        </p>
      ) : null}

      <FormStatus error={state.error} notice={state.notice} />
      <SubmitButton pending={pending}>Create account</SubmitButton>
    </form>
  )
}

export function ResetForm() {
  const [state, action, pending] = useActionState(requestResetAction, EMPTY)

  // Once the request is accepted the form is replaced by the confirmation, so the user cannot
  // sit there resubmitting and wondering whether it worked.
  if (state.ok) {
    return (
      <div role="status">
        <p>{state.notice}</p>
        <p className="mute">If it does not arrive, check your spam folder.</p>
        <p className="swap">
          <Link href="/sign-in">Back to sign in</Link>
        </p>
      </div>
    )
  }

  return (
    <form className="af" action={action} noValidate>
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="name@company.com"
        error={state.fieldErrors?.email}
      />
      <FormStatus error={state.error} />
      <SubmitButton pending={pending}>Send reset link</SubmitButton>
    </form>
  )
}

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePasswordAction, EMPTY)
  const [password, setPassword] = useState('')
  const meterId = useId()

  return (
    <form className="af" action={action} noValidate>
      <PasswordField
        label="New password"
        autoComplete="new-password"
        error={state.fieldErrors?.password}
        describedBy={meterId}
        onValueChange={setPassword}
      />
      <StrengthMeter value={password} id={meterId} />
      <FormStatus error={state.error} />
      <SubmitButton pending={pending}>Set new password</SubmitButton>
    </form>
  )
}

export function SsoForm() {
  const [state, action, pending] = useActionState(ssoSignInAction, EMPTY)

  return (
    <form className="af" action={action} noValidate>
      <Field
        label="Work email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="name@company.com"
        error={state.fieldErrors?.email}
      />
      <FormStatus error={state.error} />
      <SubmitButton pending={pending}>Continue</SubmitButton>
    </form>
  )
}

/**
 * The six-digit code from the confirmation email.
 *
 * Two forms on one page, deliberately kept separate: typing the code and asking for a new one are
 * different actions with different outcomes, and nesting them would mean one `<form>` with two
 * submit paths. They share only the address, which each carries in its own hidden field.
 */
export function ConfirmEmailForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmEmailAction, EMPTY)
  const [resendState, resendAction, resending] = useActionState(resendConfirmationAction, EMPTY)
  const id = useId()
  const errorId = `${id}-error`

  return (
    <>
      <form className="af" action={action} noValidate>
        <input type="hidden" name="email" value={email} />

        <label htmlFor={id}>Confirmation code</label>
        <input
          id={id}
          name="token"
          /*
           * inputMode numeric rather than type="number": a code is a string of six digits, not a
           * quantity. type="number" brings spinner buttons, strips leading zeros, and lets the
           * scroll wheel change the value.
           */
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={7}
          placeholder="000000"
          className="otp"
          required
          /*
           * No autoFocus. The code is the second of two routes now, and most people arriving
           * here have a link in their inbox rather than a code — pulling focus past the
           * instructions to a box they have nothing to type into reads as "this is the only
           * way in", which is exactly the wrong impression.
           */
          aria-invalid={state.fieldErrors?.token ? true : undefined}
          aria-describedby={state.fieldErrors?.token ? errorId : undefined}
        />
        {state.fieldErrors?.token ? (
          <p className="err" id={errorId}>
            {state.fieldErrors.token}
          </p>
        ) : null}

        <FormStatus error={state.error ?? state.fieldErrors?.email} />
        <SubmitButton pending={pending}>Confirm my email</SubmitButton>
      </form>

      <form action={resendAction} className="resend">
        <input type="hidden" name="email" value={email} />
        <button type="submit" className="btn ghost" disabled={resending} aria-busy={resending}>
          {resending ? 'Sending…' : 'Send the email again'}
        </button>
        {/* Announced, because the only visible change is this line appearing. */}
        <p role="status" aria-live="polite" className="mute resend-note">
          {resendState.notice ?? resendState.error ?? ''}
        </p>
      </form>

      <p className="swap">
        Wrong address? <Link href="/create-account">Start again</Link>
      </p>
    </>
  )
}
