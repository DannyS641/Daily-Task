import { addDays, diffDays, makeYmd, parseYmd, type Ymd } from './date'
import { completionKey, occursOn, type CompletionSet, type Task } from './task'

/**
 * History.
 *
 * The app stores what *rules* exist (a task, its repeat, its window) and what was *ticked off*
 * (one completion row per task per day). It does not store a row per day per task, because for
 * a daily task that would be a row per day forever.
 *
 * So history is reconstructed: for each day in the range, ask which task rules occurred on it,
 * then look up which of those were completed. That is the same `occursOn` the day view uses, so
 * a day in history and the same day viewed live can never disagree.
 */

export type DaySummary = {
  day: Ymd
  total: number
  done: number
}

export type MonthKey = { year: number; month: number } // month is 1-12

/* ------------------------------------------------------------------ */
/* Month arithmetic                                                    */
/* ------------------------------------------------------------------ */

/** Days in a month, Gregorian. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 30
}

export const firstOfMonth = (m: MonthKey): Ymd => makeYmd(m.year, m.month, 1)
export const lastOfMonth = (m: MonthKey): Ymd =>
  makeYmd(m.year, m.month, daysInMonth(m.year, m.month))

export function addMonths(m: MonthKey, n: number): MonthKey {
  // Work in absolute months so the arithmetic is one subtraction rather than a carry loop.
  const total = m.year * 12 + (m.month - 1) + n
  return { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1 }
}

export const monthOf = (ymd: Ymd): MonthKey => {
  const p = parseYmd(ymd)
  // parseYmd only returns null for a value that is not a Ymd, which the type already excludes.
  return p ? { year: p.y, month: p.m } : { year: 1970, month: 1 }
}

export const sameMonth = (a: MonthKey, b: MonthKey) => a.year === b.year && a.month === b.month

/** 1-12 → a localised month name, with the year. */
export function formatMonth(m: MonthKey, locale?: string): string {
  const d = new Date(Date.UTC(m.year, m.month - 1, 1))
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)
}

/**
 * Which weekday the month starts on, as a column offset for a grid whose first column is
 * `weekStartsOn` (0 = Sunday). Used to pad the calendar's leading blanks.
 */
export function leadingBlanks(m: MonthKey, weekStartsOn = 1): number {
  const first = firstOfMonth(m)
  const p = parseYmd(first)
  if (!p) return 0
  const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()
  return (dow - weekStartsOn + 7) % 7
}

/* ------------------------------------------------------------------ */
/* Building the summary                                                */
/* ------------------------------------------------------------------ */

/**
 * One summary per day in [from, to], inclusive.
 *
 * `cap` is a guard, not a feature: the range comes from a URL, and without a ceiling a crafted
 * `?from=1900-01-01` would ask this to walk forty thousand days times every task the account
 * owns. A month view asks for 31.
 */
export function summariseRange({
  tasks,
  done,
  from,
  to,
  cap = 400,
}: {
  tasks: readonly Task[]
  done: CompletionSet
  from: Ymd
  to: Ymd
  cap?: number
}): DaySummary[] {
  const span = diffDays(from, to)
  if (span < 0) return []
  const days = Math.min(span + 1, cap)

  const out: DaySummary[] = []
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i)
    let total = 0
    let doneCount = 0
    for (const task of tasks) {
      if (!occursOn(task, day)) continue
      total++
      if (done.has(completionKey(task.id, day))) doneCount++
    }
    out.push({ day, total, done: doneCount })
  }
  return out
}

/** Totals across a set of day summaries, for the heading of a month. */
export function totalsOf(days: readonly DaySummary[]): {
  total: number
  done: number
  percent: number
  activeDays: number
  perfectDays: number
} {
  let total = 0
  let done = 0
  let activeDays = 0
  let perfectDays = 0

  for (const d of days) {
    total += d.total
    done += d.done
    if (d.total > 0) {
      activeDays++
      if (d.done === d.total) perfectDays++
    }
  }

  return {
    total,
    done,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    activeDays,
    perfectDays,
  }
}

/**
 * How full a day's dot should look, in five steps.
 *
 * Banded rather than continuous because the calendar cell is about ten pixels of colour: a
 * linear opacity ramp across it is not readable, and five steps are distinguishable.
 */
export function intensityOf(d: DaySummary): 0 | 1 | 2 | 3 | 4 {
  if (d.total === 0) return 0
  const ratio = d.done / d.total
  if (ratio === 0) return 1
  if (ratio < 0.5) return 2
  if (ratio < 1) return 3
  return 4
}

/**
 * Every month from `from` to `to` inclusive, oldest first.
 *
 * Capped at 25 years. The bound is not about plausible use — it is about what reaches this
 * function: `from` is derived from a row the account owns, but a month picker built from an
 * unbounded span would be a free way to make the server render tens of thousands of options.
 * Hitting the cap keeps the newest months, since those are the ones anyone is looking for.
 */
export function monthsBetween(from: MonthKey, to: MonthKey, cap = 300): MonthKey[] {
  const start = from.year * 12 + (from.month - 1)
  const end = to.year * 12 + (to.month - 1)
  if (end < start) return []
  const first = Math.max(start, end - cap + 1)
  const out: MonthKey[] = []
  for (let i = first; i <= end; i += 1) {
    out.push({ year: Math.floor(i / 12), month: (i % 12) + 1 })
  }
  return out
}
