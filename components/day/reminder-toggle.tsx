'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BellIcon, BellOffIcon } from '@/components/icons'

/**
 * Turn push reminders on or off for this browser.
 *
 * A push subscription belongs to one browser on one device, not to an account, so this is a
 * per-device control and says so. The server is told nothing it cannot already see: the endpoint
 * is write-only, and the current state is read from the browser itself rather than fetched back.
 *
 * Notification permission is requested only from a real click. Browsers now reject (and some
 * permanently block) a prompt raised on page load, and the user has no way back from a denial.
 */

type State = 'checking' | 'unsupported' | 'blocked' | 'off' | 'on'

/**
 * VAPID keys travel as base64url; PushManager wants the raw bytes.
 *
 * Backed by an explicit ArrayBuffer rather than the length constructor, because the latter infers
 * ArrayBufferLike — which includes SharedArrayBuffer, and BufferSource does not accept that.
 */
function decodeKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.padEnd(base64url.length + ((4 - (base64url.length % 4)) % 4), '=')
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function ReminderToggle({ vapidPublicKey }: { vapidPublicKey: string }) {
  const [state, setState] = useState<State>('checking')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Avoids setting state after the component is gone, which React logs as a leak.
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function check() {
      if (
        typeof navigator === 'undefined' ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        if (!cancelled) setState('unsupported')
        return
      }

      try {
        // Registering here rather than on first enable, so that pushsubscriptionchange is handled
        // even for a browser that subscribed on an earlier visit.
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        const existing = await registration.pushManager.getSubscription()
        if (cancelled) return

        if (Notification.permission === 'denied') setState('blocked')
        else setState(existing ? 'on' : 'off')
      } catch {
        if (!cancelled) setState('unsupported')
      }
    }

    void check()
    return () => {
      cancelled = true
    }
  }, [])

  const enable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        if (alive.current) setState(permission === 'denied' ? 'blocked' : 'off')
        return
      }

      const registration = await navigator.serviceWorker.ready
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          // Required by Chrome: every push must result in something the user can see.
          userVisibleOnly: true,
          applicationServerKey: decodeKey(vapidPublicKey),
        }))

      const response = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      })

      if (!response.ok) {
        // Do not leave a live browser subscription the server has no record of — it would receive
        // nothing and the UI would claim reminders are on.
        await subscription.unsubscribe().catch(() => {})
        throw new Error('server')
      }

      if (alive.current) setState('on')
    } catch {
      if (alive.current) setError('Could not turn reminders on. Try again.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [vapidPublicKey])

  const disable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()

      if (subscription) {
        // Tell the server first. If the order were reversed and the request failed, the server
        // would keep pushing to an endpoint the browser had already thrown away.
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        })
        await subscription.unsubscribe()
      }

      if (alive.current) setState('off')
    } catch {
      if (alive.current) setError('Could not turn reminders off. Try again.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [])

  if (state === 'checking' || state === 'unsupported') return null

  if (state === 'blocked') {
    return (
      <p className="mute rem-note">
        Notifications are blocked for this site. Allow them in your browser’s site settings to get
        reminders here.
      </p>
    )
  }

  const on = state === 'on'

  /*
   * A glyph with a real name, not a worded button.
   *
   * aria-pressed rather than a changing label: as an icon the control no longer says "on" or
   * "off" in its text, so the state has to live in semantics instead. The label stays constant
   * ("Reminders on this device") and the pressed state carries whether it is on, which is how
   * assistive technology expects a toggle to behave.
   *
   * Still filled when on. A bell outline and a bell outline with a slash are two drawings most
   * people have to stop and compare; a filled accent square against an empty one is not.
   */
  return (
    <div className="rem">
      <button
        type="button"
        className="ibtn"
        data-on={on || undefined}
        onClick={on ? disable : enable}
        disabled={busy}
        aria-busy={busy}
        aria-pressed={on}
        aria-label="Reminders on this device"
        data-tip={busy ? 'Working…' : on ? 'Reminders on — this device' : 'Turn on reminders'}
      >
        {on ? <BellIcon size={18} /> : <BellOffIcon size={18} />}
      </button>

      {/* Errors are announced, not just shown: this control is often used from the keyboard. */}
      <span role="status" aria-live="polite" className="rem-note">
        {error}
      </span>
    </div>
  )
}
