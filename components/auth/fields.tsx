'use client'

import { useId, useState } from 'react'

/**
 * Form fields for the auth screens.
 *
 * Every control here is wired to its own <label htmlFor>, and errors are tied to the input with
 * aria-describedby + aria-invalid. The audit found v1's equivalents labelled only by a <legend>
 * on the surrounding fieldset — which names the group, not the field — and signalled an empty
 * title by swapping the placeholder text, which announces nothing at all.
 */

export function Field({
  label,
  name,
  type = 'text',
  error,
  autoComplete,
  placeholder,
  defaultValue,
  required,
}: {
  label: string
  name: string
  type?: string
  error?: string
  autoComplete?: string
  placeholder?: string
  defaultValue?: string
  required?: boolean
}) {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        defaultValue={defaultValue}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error ? (
        <p className="err" id={errorId}>
          {error}
        </p>
      ) : null}
    </>
  )
}

export function PasswordField({
  label = 'Password',
  name = 'password',
  error,
  autoComplete = 'current-password',
  describedBy,
  onValueChange,
}: {
  label?: string
  name?: string
  error?: string
  autoComplete?: string
  describedBy?: string
  onValueChange?: (value: string) => void
}) {
  const id = useId()
  const errorId = `${id}-error`
  const [shown, setShown] = useState(false)

  const described = [error ? errorId : null, describedBy ?? null].filter(Boolean).join(' ')

  return (
    <>
      <label htmlFor={id}>{label}</label>
      <span className="pw">
        <input
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          onChange={onValueChange ? (e) => onValueChange(e.target.value) : undefined}
        />
        <button
          type="button"
          className="eye"
          /* aria-pressed communicates the toggle state; the label stays constant so the
             accessible name does not change out from under a screen reader mid-interaction. */
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      </span>
      {error ? (
        <p className="err" id={errorId}>
          {error}
        </p>
      ) : null}
    </>
  )
}

/** Four-segment strength hint. Advisory only — the real rules are enforced server-side. */
export function StrengthMeter({ value, id }: { value: string; id: string }) {
  const score = [
    value.length >= 8,
    /\d/.test(value),
    /[a-z]/.test(value) && /[A-Z]/.test(value),
    /[^A-Za-z0-9]/.test(value) || value.length >= 12,
  ].filter(Boolean).length

  const label = !value
    ? 'At least 8 characters, including a number.'
    : (['Too weak', 'Weak', 'Fair', 'Good', 'Strong'][score] ?? '')

  return (
    <>
      <div className="meter" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={value && i < score ? 'on' : undefined} />
        ))}
      </div>
      {/* The meter itself is decorative; this line is the accessible version of it. */}
      <p className="mlabel" id={id}>
        {label}
      </p>
    </>
  )
}

/**
 * Status and error output for a whole form.
 *
 * role="alert" on a region that is in the DOM from the start, so the message is announced when it
 * appears. v1 rendered its error paragraph only when there was an error, which means the live
 * region did not exist at the moment the text arrived and screen readers stayed silent.
 */
export function FormStatus({ error, notice }: { error?: string; notice?: string }) {
  return (
    <div aria-live="polite" aria-atomic="true">
      {error ? (
        <p className="err" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className="hint">{notice}</p> : null}
    </div>
  )
}

/**
 * The submit button becomes its own progress indicator.
 *
 * Sign-in, sign-up and the rest are network round trips of unknown length, so there is no real
 * percentage to show and an indeterminate bar is the honest form: it says "still going", not
 * "nearly there". It is drawn inside the button rather than beside it, so the thing you pressed
 * is the thing reporting back, and the button keeps its exact size — a spinner appearing next
 * to it would reflow the form at the moment the user is waiting on it.
 *
 * `disabled` while pending is what actually prevents a double submit; the motion only explains
 * why the second press did nothing.
 */
export function SubmitButton({ children, pending }: { children: React.ReactNode; pending: boolean }) {
  return (
    <button
      className="btn pri wide prog"
      type="submit"
      disabled={pending}
      aria-busy={pending}
      data-pending={pending || undefined}
    >
      <span className="prog-label">{pending ? 'Working…' : children}</span>
    </button>
  )
}
