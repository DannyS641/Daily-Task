'use client'

import { useEffect, useState } from 'react'
import { formatTimeOfDay, nowMinutesIn } from '@/lib/domain/date'
import { nextUp, type Task } from '@/lib/domain/task'

/**
 * The "Next up" line.
 *
 * Client-side because it depends on the current minute, and re-rendered once a minute rather than
 * on a 15-second timer: nothing it displays can change faster than that, and v1's 15-second
 * full-page re-render was what stole focus out of the list mid-interaction.
 *
 * aria-live="polite" so the change is announced when it happens. v1 updated this text silently,
 * which the audit flagged under WCAG 4.1.3: a sighted user sees the day move on, a screen-reader
 * user is told nothing.
 */
export function NextUp({
  tasks,
  day,
  today,
  timeZone,
  doneKeys,
}: {
  tasks: Task[]
  day: string
  today: string
  timeZone: string
  doneKeys: string[]
}) {
  const [minutes, setMinutes] = useState<number | null>(null)

  useEffect(() => {
    const update = () => setMinutes(nowMinutesIn(timeZone))
    update()

    // Align the first tick to the start of the next minute, then settle into a 60s interval, so
    // the line turns over when the clock does rather than up to a minute late.
    let interval: ReturnType<typeof setInterval> | undefined
    const timeout = setTimeout(() => {
      update()
      interval = setInterval(update, 60_000)
    }, (60 - new Date().getSeconds()) * 1000)

    return () => {
      clearTimeout(timeout)
      if (interval) clearInterval(interval)
    }
  }, [timeZone])

  // Only meaningful for today: "next up" on a past or future day is not a thing.
  if (day !== today || minutes === null) return <p className="nextup" aria-live="polite" />

  const done = new Set(doneKeys)
  const next = nextUp(tasks, day, done, minutes)
  const remaining = tasks.filter((t) => !done.has(`${t.id}\u0000${day}`)).length

  const text = next
    ? `Next up: ${formatTimeOfDay(next.time)} · ${next.title}`
    : remaining > 0
      ? 'Nothing else timed for today.'
      : ''

  return (
    <p className="nextup" aria-live="polite">
      {text}
    </p>
  )
}
