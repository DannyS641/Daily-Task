'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { siteUrl } from '@/lib/env'
import { safeInternalPath } from '@/lib/domain/url'

export type AuthState = {
  error?: string
  fieldErrors?: Partial<Record<'email' | 'password' | 'name' | 'terms' | 'token', string>>
  notice?: string
  ok?: boolean
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const email = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(254)
  .email('Enter a valid email address.')

/**
 * Password rules are enforced here, on the server, not only in the browser.
 * The mockup's strength meter is a hint for the user; it is not a control, because anything
 * running in the page can be bypassed by posting the form directly.
 */
const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(72, 'Use at most 72 characters.') // bcrypt truncates beyond 72 bytes; refuse rather than silently cut
  .refine((v) => /\d/.test(v), 'Include at least one number.')

const signInSchema = z.object({ email, password: z.string().min(1, 'Enter your password.') })
const signUpSchema = z.object({
  name: z.string().trim().min(1, 'Enter your full name.').max(120),
  email,
  password,
  terms: z.literal('on', { message: 'Please accept the terms of use to continue.' }),
})

function fieldErrorsFrom(err: z.ZodError): AuthState['fieldErrors'] {
  const out: Record<string, string> = {}
  for (const issue of err.issues) {
    const key = String(issue.path[0] ?? '')
    if (key && !out[key]) out[key] = issue.message
  }
  return out as AuthState['fieldErrors']
}

/**
 * Only ever redirect to a path on this site.
 *
 * The rule itself lives in lib/domain/url.ts, which is a pure module with its own tests. It used
 * to be three hand-rolled prefix tests in three files, all of which shared the same hole: a tab
 * character (`/\t/evil.example`) passed every one of them, and the browser then stripped the tab
 * and navigated off-origin.
 *
 * Not exported. Everything in a 'use server' module becomes a callable server-action endpoint,
 * and there is no reason to publish a string sanitiser as an HTTP route.
 */
function safeNext(next: unknown): string {
  return safeInternalPath(next)
}

/* ------------------------------------------------------------------ */
/* Email + password                                                    */
/* ------------------------------------------------------------------ */

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  })

  if (error) {
    // One message for "no such account" and for "wrong password". Distinguishing them turns the
    // sign-in form into an account-existence oracle.
    return { error: 'That email and password do not match an account.' }
  }

  const next = safeNext(formData.get('next'))
  revalidatePath('/', 'layout')
  redirect(next)
}

export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
    terms: formData.get('terms'),
  })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.name },
      /*
       * Still set, and still needed.
       *
       * Supabase decides between a link and a code by what the email template contains, not by
       * what the client asks for. A template carrying both {{ .Token }} and {{ .ConfirmationURL }}
       * gives the user either route — type the six digits here, or click through on the phone
       * the mail arrived on. Dropping this would quietly break the second one.
       */
      emailRedirectTo: `${siteUrl()}/auth/confirm`,
    },
  })

  if (error) {
    // Supabase rate limits signups; surface that honestly rather than as a generic failure.
    if (error.status === 429) {
      return { error: 'Too many attempts. Wait a minute and try again.' }
    }
    return { error: 'Could not create the account. Try again.' }
  }

  // With email confirmation on, Supabase returns a user with no session and an obfuscated
  // identity list for an address that already exists. Same message either way, so this does not
  // become an account-existence oracle either.
  if (data.session) {
    revalidatePath('/', 'layout')
    redirect('/')
  }

  /*
   * Straight to the code entry page rather than a "check your email" notice.
   *
   * The address travels in the query string because this is a fresh redirect with no session to
   * hang it on, and the next page has to know whose code it is verifying. That makes it
   * attacker-settable, which is fine: it controls only which address the typed code is checked
   * against, and a code is only ever valid for the address it was sent to. Nothing is disclosed
   * — the page does not confirm whether an account exists for whatever is put there.
   */
  redirect(`/confirm-email?email=${encodeURIComponent(parsed.data.email)}`)
}

/* ------------------------------------------------------------------ */
/* Email confirmation by code                                          */
/* ------------------------------------------------------------------ */

const otpSchema = z.object({
  email: z.string().email('Enter the address you signed up with.'),
  // Supabase issues six digits. Spaces are stripped first, because people paste them that way.
  token: z
    .string()
    .transform((v) => v.replace(/\s+/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.')),
})

/**
 * Verify the signup code and sign the person in.
 *
 * On success this is a real session, so the redirect goes to the day view — there is no second
 * "now sign in" step, which would be asking someone to prove themselves twice in a row.
 */
export async function confirmEmailAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = otpSchema.safeParse({
    email: formData.get('email'),
    token: formData.get('token'),
  })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.token,
    type: 'signup',
  })

  if (error) {
    if (error.status === 429) return { error: 'Too many attempts. Wait a minute and try again.' }
    /*
     * One message for wrong, expired and never-issued.
     *
     * Distinguishing them would turn this form into an oracle: "that code has expired" confirms
     * an account exists for the address, which is exactly what signUpAction above goes to
     * trouble not to reveal.
     */
    return { error: 'That code is not valid or has expired. Request a new one below.' }
  }

  revalidatePath('/', 'layout')
  redirect('/')
}

/** Send another code to the same address. */
export async function resendConfirmationAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = z.string().email().safeParse(formData.get('email'))
  if (!email.success) return { error: 'Enter the address you signed up with.' }

  const supabase = await createClient()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.data,
    options: { emailRedirectTo: `${siteUrl()}/auth/confirm` },
  })

  if (error && error.status === 429) {
    return { error: 'A code was sent recently. Wait a minute before asking for another.' }
  }

  // Deliberately the same answer whether or not there was an account to resend to.
  return { ok: true, notice: 'If that address is waiting to be confirmed, a new code is on its way.' }
}

export async function requestResetAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = z.object({ email }).safeParse({ email: formData.get('email') })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const supabase = await createClient()
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${siteUrl()}/auth/confirm?next=/update-password`,
  })

  // Deliberately ignoring the result. The response is identical whether or not an account exists,
  // which is the whole point of this screen's wording.
  return {
    ok: true,
    notice: `If an account exists for ${parsed.data.email}, a reset link is on its way.`,
  }
}

export async function updatePasswordAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = z.object({ password }).safeParse({ password: formData.get('password') })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const supabase = await createClient()

  // The recovery link has already established a session by this point; without one there is
  // nothing to update, and letting it through would be a silent no-op reported as success.
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) {
    return { error: 'That reset link has expired. Request a new one.' }
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (error) {
    return { error: error.message || 'Could not update the password. Try again.' }
  }

  revalidatePath('/', 'layout')
  redirect('/')
}

/* ------------------------------------------------------------------ */
/* OAuth                                                               */
/* ------------------------------------------------------------------ */

const PROVIDERS = { google: 'google', azure: 'azure' } as const
export type OAuthProvider = keyof typeof PROVIDERS

export async function oauthSignInAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const raw = formData.get('provider')
  if (typeof raw !== 'string' || !(raw in PROVIDERS)) {
    return { error: 'Unknown sign-in method.' }
  }
  const provider = PROVIDERS[raw as OAuthProvider]
  const next = safeNext(formData.get('next'))

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
      // Entra needs these scopes to return an email and a display name.
      ...(provider === 'azure' ? { scopes: 'openid profile email offline_access' } : {}),
    },
  })

  if (error || !data.url) {
    return { error: 'Could not reach that sign-in provider. Try again, or use email and password.' }
  }

  redirect(data.url)
}

/**
 * Single sign-on by email domain (SAML).
 *
 * This is real SSO, not a relabelled Microsoft button: Supabase looks up an identity provider
 * registered for the address's domain. If the organisation has not registered one, the user is
 * told that plainly and pointed at the methods that do work, rather than being bounced into a
 * provider that happens to be configured for somebody else.
 */
export async function ssoSignInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = z.object({ email }).safeParse({ email: formData.get('email') })
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }

  const domain = parsed.data.email.split('@')[1]
  if (!domain) return { fieldErrors: { email: 'Enter a valid work email address.' } }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithSSO({
    domain,
    options: { redirectTo: `${siteUrl()}/auth/callback` },
  })

  if (error || !data?.url) {
    return {
      error: `Single sign-on is not set up for ${domain}. Use Microsoft, Google, or your email and password.`,
    }
  }

  redirect(data.url)
}

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

export async function signOutAction() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/sign-in')
}
