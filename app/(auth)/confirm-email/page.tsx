import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { ConfirmEmailForm } from '@/components/auth/forms'

export const metadata: Metadata = { title: 'Confirm your email' }

/**
 * Where sign-up lands.
 *
 * It used to lead with the six-digit code box, on the assumption that the confirmation email
 * contains a code. Whether it does is a property of the Supabase project, not of this app:
 * Supabase chooses between sending a code and sending a link purely by what the "Confirm
 * signup" template contains, and the stock template contains only a link. On a free project
 * that template cannot be edited at all until custom SMTP is configured, so for most new
 * deployments the code box was a field the email never gave anyone anything to type — the page
 * looked broken while the flow underneath worked perfectly.
 *
 * So it leads with the route that always works and offers the code as the alternative. Both are
 * wired up — /auth/confirm handles the link, confirmEmailAction handles the code — and the page
 * cannot know which of the two arrived, so it names both rather than guessing.
 *
 * The address arrives in the query string, which means it is attacker-settable. That is fine and
 * deliberate — it decides only which address a typed code is checked against, and a code is only
 * ever valid for the address it was sent to. It is validated as an email purely so the page does
 * not render an arbitrary string back at the reader.
 */
export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>
}) {
  const sp = await searchParams
  const parsed = z.string().email().safeParse(sp.email)

  // Nothing usable to verify against, so there is no form to show. Back to the start.
  if (!parsed.success) redirect('/create-account')

  return (
    <>
      <h1 tabIndex={-1}>Check your email</h1>
      <p className="sub">
        We sent a message to <strong>{parsed.data}</strong>. The account exists already — it just
        cannot sign in until the address is confirmed.
      </p>

      <ol className="steps">
        <li>
          <b>If the email has a button or a link</b>
          <span>
            Open it on this device. That confirms the address and signs you in; there is nothing
            to type here.
          </span>
        </li>
        <li>
          <b>If the email has a 6-digit code</b>
          <span>Type it below. It expires an hour after it was sent.</span>
        </li>
      </ol>

      <ConfirmEmailForm email={parsed.data} />

      <p className="swap">
        <Link href="/sign-in">Back to sign in</Link>
      </p>
    </>
  )
}
