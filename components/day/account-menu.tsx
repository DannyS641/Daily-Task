'use client'

import Link from 'next/link'
import { GearIcon, HistoryIcon } from '@/components/icons'
import { SignOutButton } from '@/components/sign-out-button'

function initialsOf(name: string | null, email: string | null): string {
  const source = name?.trim() || email?.split('@')[0] || ''
  const words = source.split(/[\s._-]+/).filter(Boolean)
  const letters = words.slice(0, 2).map((w) => w[0] ?? '')
  return (letters.join('') || '?').toUpperCase()
}

const PROVIDER_LABELS: Record<string, string> = {
  email: 'Email account',
  azure: 'Work or school account',
  google: 'Google account',
  sso: 'Single sign-on',
}

export function AccountMenu({
  displayName,
  email,
  provider,
}: {
  displayName: string | null
  email: string | null
  provider: string
}) {
  const name = displayName?.trim() || email?.split('@')[0] || 'Signed in'

  return (
    <div className="acct">
      {/* The avatar is initials of a name shown in full right beside it, so to a screen reader it
          is pure duplication. Hidden rather than labelled. */}
      <span className="av" aria-hidden="true">
        {initialsOf(displayName, email)}
      </span>
      <span className="who">
        <b>{name}</b>
        <small>{PROVIDER_LABELS[provider] ?? 'Signed in'}</small>
      </span>

      {/*
        Icons, not labelled buttons. Four worded controls across the top of a page whose subject
        is a day's tasks is four things competing with the day for attention; as glyphs they
        become a tool strip and the eye goes past them to the content. Each keeps a real
        accessible name in aria-label and shows it on hover and on keyboard focus, so nothing is
        learned by trial and error.

        A link, not a menu. There are three destinations; a popup to hold them would be more
        machinery than the thing it contains.
      */}
      <Link
        href="/history"
        className="ibtn"
        aria-label="History"
        data-tip="History"
      >
        <HistoryIcon size={18} />
      </Link>
      <Link
        href="/settings"
        className="ibtn"
        aria-label="Settings and account"
        data-tip="Settings"
      >
        <GearIcon size={18} />
      </Link>
      <SignOutButton />
    </div>
  )
}
