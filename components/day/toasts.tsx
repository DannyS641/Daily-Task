'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BellIcon, CheckIcon } from '@/components/icons'

export type Toast =
  | { kind: 'info'; id: string; message: string }
  | {
      kind: 'reminder'
      id: string
      taskId: string
      day: string
      title: string
      details: string
      when: string
      heading: string
    }

let counter = 0
export const nextToastId = () => `toast-${++counter}`

/**
 * Toast stack.
 *
 * The audit's finding against v1: the container was aria-live="assertive", held role="alert"
 * children (so everything was announced twice), contained interactive buttons, and pruned itself
 * to three entries plus a 3.8-second timer — so a reminder could be announced and then removed
 * before the user reached its Done button, and several reminders landing together would delete
 * each other unseen.
 *
 * The fix is to separate the two jobs:
 *   - Announcement is a single visually-hidden polite live region holding text only.
 *   - The visible stack is NOT a live region, so its buttons are stable, reachable targets.
 *   - Reminders never auto-dismiss and are never pruned. Only transient confirmations expire.
 */
export function Toasts({
  toasts,
  onDismiss,
  onComplete,
  onSnooze,
}: {
  toasts: Toast[]
  onDismiss: (id: string) => void
  onComplete: (taskId: string, day: string, toastId: string) => void
  onSnooze: (id: string) => void
}) {
  const [announcement, setAnnouncement] = useState('')
  const announced = useRef(new Set<string>())

  useEffect(() => {
    const fresh = toasts.filter((t) => !announced.current.has(t.id))
    if (fresh.length === 0) return
    for (const t of fresh) announced.current.add(t.id)

    setAnnouncement(
      fresh
        .map((t) => (t.kind === 'info' ? t.message : `${t.heading} at ${t.when}. ${t.title}.`))
        .join(' '),
    )
  }, [toasts])

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="false">
        {announcement}
      </div>

      <div className="toasts">
        {toasts.map((t) =>
          t.kind === 'info' ? (
            <div key={t.id} className="toast info">
              {t.message}
            </div>
          ) : (
            <div key={t.id} className="toast">
              <div className="tb">
                <BellIcon />
              </div>
              <div>
                <p className="tk">
                  {t.heading} · {t.when}
                </p>
                <p className="tn">{t.title}</p>
                {t.details ? <p className="td">{t.details}</p> : null}
                <div className="ta">
                  <button type="button" onClick={() => onComplete(t.taskId, t.day, t.id)}>
                    <CheckIcon />
                    Done
                  </button>
                  <button type="button" onClick={() => onSnooze(t.id)}>
                    Snooze 10 min
                  </button>
                  <button type="button" onClick={() => onDismiss(t.id)}>
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          ),
        )}
      </div>
    </>
  )
}

/** Toast state, with auto-expiry for transient confirmations only. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: string) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const push = useCallback(
    (toast: Toast) => {
      setToasts((list) => {
        if (list.some((t) => t.id === toast.id)) return list
        // Only transient confirmations are capped. Reminders stay until acted on.
        const infos = list.filter((t) => t.kind === 'info')
        const trimmed = toast.kind === 'info' && infos.length >= 2
          ? list.filter((t) => t.id !== infos[0]!.id)
          : list
        return [toast, ...trimmed]
      })

      if (toast.kind === 'info') {
        timers.current.set(
          toast.id,
          setTimeout(() => dismiss(toast.id), 5000),
        )
      }
    },
    [dismiss],
  )

  const info = useCallback((message: string) => push({ kind: 'info', id: nextToastId(), message }), [push])

  useEffect(() => {
    const map = timers.current
    return () => {
      for (const t of map.values()) clearTimeout(t)
      map.clear()
    }
  }, [])

  return { toasts, push, info, dismiss }
}
