'use client'

import { useCallback, useState, useTransition } from 'react'
import { signOutAction } from '@/lib/actions/auth'
import { SignOutIcon } from '@/components/icons'

/**
 * Sign out, and take this device's push subscription with you.
 *
 * Signing out used to end the session and nothing else. The browser kept its push subscription,
 * the row kept pointing at it, and the next reminder arrived on a signed-out device carrying the
 * previous account's task title in the notification body — on a shared or borrowed machine that
 * is someone else's day leaking onto a screen they no longer have access to.
 *
 * Order matters twice over. The server is told first, because the DELETE is authorised by the
 * session cookie: once `signOut` has run, the row can no longer be deleted by this browser at
 * all, and it would sit there being pushed to forever. The browser's own `unsubscribe()` comes
 * second, and the session ends last.
 *
 * A failure anywhere in the teardown must not strand someone signed in. Every step is caught,
 * and the sign-out happens regardless — being signed out with a stale subscription is recoverable
 * from the next sign-in, being unable to sign out is not.
 */
async function dropPushSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return

    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return

    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return

    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
      // The redirect is about to navigate away; keepalive lets the request outlive the page.
      keepalive: true,
    }).catch(() => {})

    await subscription.unsubscribe().catch(() => {})
  } catch {
    // Teardown is best effort. Signing out is not.
  }
}

/**
 * `icon` is the header's form: a glyph with its name in aria-label and in a tooltip. Elsewhere —
 * the settings page, where there is room and the action deserves to be read before it is taken —
 * it keeps its words.
 */
export function SignOutButton({ variant = 'icon' }: { variant?: 'icon' | 'labelled' }) {
  const [pending, startTransition] = useTransition()
  const [leaving, setLeaving] = useState(false)

  const onClick = useCallback(() => {
    setLeaving(true)
    void dropPushSubscription().finally(() => {
      startTransition(() => {
        void signOutAction()
      })
    })
  }, [])

  const busy = leaving || pending

  if (variant === 'labelled') {
    return (
      <button className="btn" type="button" onClick={onClick} disabled={busy} aria-busy={busy}>
        <SignOutIcon size={16} />
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
    )
  }

  return (
    <button
      className="ibtn danger"
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      aria-label="Sign out"
      data-tip="Sign out"
      data-tip-align="end"
    >
      <SignOutIcon size={18} />
    </button>
  )
}
