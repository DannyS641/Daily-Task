import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient, getUser } from '@/lib/supabase/server'
import { settingsFromRow } from '@/lib/domain/settings'
import { ArrowLeftIcon, BrandMark, HistoryIcon, KeyIcon } from '@/components/icons'
import { SettingsForm } from '@/components/settings/settings-form'
import { TimeZoneCard } from '@/components/settings/time-zone-card'
import { SignOutButton } from '@/components/sign-out-button'

export const metadata: Metadata = { title: 'Settings' }
export const dynamic = 'force-dynamic'

const PROVIDER_LABELS: Record<string, string> = {
  email: 'Email account',
  azure: 'Work or school account',
  google: 'Google account',
  sso: 'Single sign-on',
}

function initialsOf(name: string | null, email: string | null): string {
  const source = name?.trim() || email?.split('@')[0] || ''
  const words = source.split(/[\s._-]+/).filter(Boolean)
  const letters = words.slice(0, 2).map((w) => w[0] ?? '')
  return (letters.join('') || '?').toUpperCase()
}

/**
 * Account settings.
 *
 * Everything here is either a preference stored on the profile row or a link into a flow that
 * already exists. Password changes in particular are deliberately *not* reimplemented: they go
 * through the same reset-by-email route as the signed-out case, because that route already
 * proves control of the mailbox, and a second in-app path would be a second thing to get wrong.
 */
export default async function SettingsPage() {
  const user = await getUser()
  if (!user) redirect('/sign-in')

  const supabase = await createClient()
  const { data: profile } = await supabase
    .from('profiles')
    /*
     * '*' rather than a column list, deliberately.
     *
     * PostgREST fails the whole select if one named column does not exist, so listing
     * theme/reminder_sound would make this query — and with it the time zone, which decides what
     * 'today' means — fail outright on any database where migration 0004 has not been applied
     * yet. Asking for the row and reading defensively degrades to defaults instead of breaking.
     * The row is the caller's own and RLS-scoped, so there is nothing extra to withhold.
     */
    .select('*')
    .eq('id', user.id)
    .maybeSingle()

  const settings = settingsFromRow(profile)
  const provider = user.app_metadata?.provider ?? 'email'
  // Only an email/password account has a password to reset. For the rest it lives with Google
  // or Microsoft, and sending them to a reset form would be a dead end.
  const hasPassword = provider === 'email'
  const name = settings.displayName?.trim() || user.email?.split('@')[0] || 'Your account'

  return (
    <>
      <header className="band top">
        <div className="wrap bar1">
          <Link href="/" className="brand">
            <BrandMark />
            Daily tasks
          </Link>
          <div className="bar-r">
            <Link href="/history" className="ibtn" aria-label="History" data-tip="History">
              <HistoryIcon size={18} />
            </Link>
            <Link
              href="/"
              className="ibtn"
              aria-label="Back to today"
              data-tip="Back to today"
              data-tip-align="end"
            >
              <ArrowLeftIcon size={18} />
            </Link>
          </div>
        </div>
      </header>

      <main className="band">
        <div className="wrap set-wrap">
          {/*
            Who you are, before what you can change.
            "Settings / Signed in as <email>" made the identity a footnote to the page title. On
            a page whose entire subject is this one account, the account is the heading.
          */}
          <div className="set-id">
            <span className="set-av" aria-hidden="true">
              {initialsOf(settings.displayName, user.email ?? null)}
            </span>
            <div>
              <h1>{name}</h1>
              <p className="set-id-sub">
                <span>{user.email ?? 'Signed in'}</span>
                <span className="set-chip">{PROVIDER_LABELS[provider] ?? 'Signed in'}</span>
              </p>
            </div>
          </div>

          <SettingsForm settings={settings} />

          <TimeZoneCard saved={settings.timeZone} />

          {/*
            One card, three rows. History, password and sign out are not settings — nothing on
            them is chosen and saved — so giving each a full card of its own padded the page out
            and made the things that *are* settings harder to find among them.
          */}
          <section className="set-group">
            <div className="set-head">
              <span className="set-ico" aria-hidden="true">
                <KeyIcon size={18} />
              </span>
              <div>
                <h2>Account</h2>
                <p className="set-note">Everything else that belongs to this account.</p>
              </div>
            </div>

            <ul className="set-rows">
              <li>
                <div>
                  <b>History</b>
                  <small>Every day you have planned, by month, with what you finished.</small>
                </div>
                <Link href="/history" className="btn ghost">
                  Open
                </Link>
              </li>

              <li>
                <div>
                  <b>Password</b>
                  {hasPassword ? (
                    <small>
                      We email a link to {user.email ?? 'your address'}. Following it sets a new
                      password without needing the old one.
                    </small>
                  ) : (
                    <small>
                      You sign in with{' '}
                      {provider === 'google'
                        ? 'Google'
                        : provider === 'azure'
                          ? 'Microsoft'
                          : provider}
                      . Your password is managed there, not here.
                    </small>
                  )}
                </div>
                {hasPassword ? (
                  <Link href="/reset-password" className="btn ghost">
                    Send a link
                  </Link>
                ) : null}
              </li>

              <li>
                <div>
                  <b>Sign out</b>
                  <small>
                    Ends the session on this device and stops push reminders reaching this
                    browser, so the next person to use it does not get your notifications.
                  </small>
                </div>
                <SignOutButton variant="labelled" />
              </li>
            </ul>
          </section>
        </div>
      </main>
    </>
  )
}
