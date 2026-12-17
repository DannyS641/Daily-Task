'use client'

import { useEffect, useRef } from 'react'
import { setTimeZoneAction } from '@/lib/actions/tasks'

/**
 * Keeps the stored timezone in step with the browser's.
 *
 * The server and the push scheduler both need to know what day it is for this user, and neither
 * can ask the browser at the moment it matters. So the browser tells us, once, whenever it
 * notices a difference — after a move, or on first sign-in when the stored value is still the
 * 'UTC' default.
 *
 * Renders nothing.
 */
export function TimeZoneSync({ stored }: { stored: string | null }) {
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return

    let local: string | undefined
    try {
      local = Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch {
      return
    }
    if (!local || local === stored) return

    sent.current = true
    // Fire and forget: a failure here degrades day boundaries, it does not break the page, and
    // interrupting the user about it would be noise.
    void setTimeZoneAction(local)
  }, [stored])

  return null
}
