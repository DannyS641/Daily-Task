/**
 * The task model and every rule that operates on it.
 *
 * Pure functions only — no React, no Supabase, no DOM. That is deliberate: in v1 all of this logic
 * lived inside one browser-only IIFE with nothing exported, so none of it could be tested and the
 * date and repeat bugs went unnoticed. Everything here is unit-tested in tests/domain.test.ts and
 * is shared verbatim by the UI, the server actions and the push scheduler, so the three cannot
 * drift apart about when a reminder is due.
 */

import {
  type Hm,
  type Ymd,
  addDays,
  diffDays,
  isHm,
  isWeekday,
  isYmd,
  minutesOfDay,
  zonedTimeToUtc,
} from './date'

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

export const CATEGORIES = ['work', 'personal', 'health', 'errand'] as const
export type Category = (typeof CATEGORIES)[number]

export const CATEGORY_LABELS: Record<Category, string> = {
  work: 'Work',
  personal: 'Personal',
  health: 'Health',
  errand: 'Errand',
}

export const REPEATS = ['once', 'daily', 'weekdays'] as const
export type Repeat = (typeof REPEATS)[number]

export const REPEAT_LABELS: Record<Repeat, string> = {
  once: 'Just this day',
  daily: 'Every day',
  weekdays: 'Weekdays',
}

/** Minutes of lead time offered in the UI. An empty selection means no reminder. */
export const REMINDER_LEADS = [0, 5, 10, 15, 30, 60] as const
export type ReminderLead = (typeof REMINDER_LEADS)[number]

/**
 * What a new task reminds at unless told otherwise.
 *
 * Two reminders, not one: a single nudge at T-10 is easy to be in the middle of something for,
 * and a single nudge at T-30 is far enough out to be forgotten again by the time it matters.
 * Thirty minutes to decide to wrap up, ten to actually move.
 */
export const DEFAULT_REMIND_LEADS: readonly number[] = [30, 10]

/** How many reminders one task may carry. A cap so a task cannot become a notification storm. */
export const MAX_REMIND_LEADS = 4

export function reminderLabel(lead: number | null): string {
  if (lead === null) return 'Off'
  if (lead === 0) return 'At start time'
  if (lead === 60) return '1 hour before'
  return `${lead} min before`
}

/**
 * One phrase for a whole set of leads: "30 and 10 min before", "1 hour, 30 and 10 min before".
 *
 * Built by hand rather than with Intl.ListFormat because the units have to collapse — "30 min
 * before and 10 min before" is how a machine says it, not a person.
 */
export function remindersLabel(leads: readonly number[]): string {
  const sorted = sortLeads(leads)
  if (sorted.length === 0) return 'Off'
  if (sorted.length === 1) return reminderLabel(sorted[0] ?? null)

  // "At start time" has no "N min" shape, so it is appended rather than folded into the list.
  const atStart = sorted.includes(0)
  const ahead = sorted.filter((l) => l !== 0)

  /*
   * The last lead carries the unit; earlier ones repeat it only when theirs differs.
   *
   * So [30, 10] reads "30 and 10 min before" rather than "30 min and 10 min before", while
   * [60, 30, 10] keeps the hour explicit: "1 hour, 30 and 10 min before".
   */
  const unit = (l: number) => (l === 60 ? 'hour' : 'min')
  const amount = (l: number) => (l === 60 ? '1' : String(l))

  let phrase: string
  if (ahead.length === 0) {
    phrase = ''
  } else {
    const last = ahead[ahead.length - 1] ?? 0
    const lastUnit = unit(last)
    const render = (l: number) => (unit(l) === lastUnit ? amount(l) : `${amount(l)} ${unit(l)}`)
    const head = ahead.slice(0, -1).map(render)
    const tail = `${amount(last)} ${lastUnit} before`
    phrase = head.length === 0 ? tail : `${head.join(', ')} and ${tail}`
  }

  if (!atStart) return phrase
  return phrase ? `${phrase}, and at start time` : 'At start time'
}

/** Longest lead first, de-duplicated. The order reminders actually fire in. */
export function sortLeads(leads: readonly number[]): number[] {
  return [...new Set(leads)].sort((a, b) => b - a)
}

/**
 * Narrow an untrusted list of leads to the ones this app recognises.
 *
 * Membership is tested against the frozen set, not by indexing an object, for the same reason
 * categories are: an inherited key such as 'constructor' must not pass as a valid value.
 */
export function normaliseLeads(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const out: number[] = []
  for (const raw of value) {
    /*
     * Numbers and digit strings only — never `Number(raw)` on whatever turns up.
     *
     * That coercion maps null, undefined, '', ' ', false and [] all to 0, and 0 is a legitimate
     * lead meaning "at start time". So a row carrying a null would have armed a reminder nobody
     * asked for. It is the same trap the category and repeat guards above exist to avoid, one
     * type along.
     */
    let n: number
    if (typeof raw === 'number') n = raw
    else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) n = Number(raw.trim())
    else continue

    if (Number.isFinite(n) && isReminderLead(n)) out.push(n)
  }
  return sortLeads(out).slice(0, MAX_REMIND_LEADS)
}

/**
 * v1 validated these three fields by indexing a plain object literal and testing the result for
 * truthiness — `CATS[d.cat] ? d.cat : 'work'`. A stored value of `"constructor"` or `"toString"`
 * resolves through Object.prototype, passes the check, and is then written into markup unescaped.
 * Membership is tested against a frozen list instead, which has no prototype chain to fall through.
 */
const CATEGORY_SET: ReadonlySet<string> = new Set(CATEGORIES)
const REPEAT_SET: ReadonlySet<string> = new Set(REPEATS)
const LEAD_SET: ReadonlySet<number> = new Set(REMINDER_LEADS)

export const isCategory = (v: unknown): v is Category => typeof v === 'string' && CATEGORY_SET.has(v)
export const isRepeat = (v: unknown): v is Repeat => typeof v === 'string' && REPEAT_SET.has(v)
export const isReminderLead = (v: unknown): v is ReminderLead =>
  typeof v === 'number' && Number.isInteger(v) && LEAD_SET.has(v)

export const TITLE_MAX = 120
export const DETAILS_MAX = 2000

/* ------------------------------------------------------------------ */
/* The model                                                           */
/* ------------------------------------------------------------------ */

export interface Task {
  id: string
  title: string
  details: string
  /** `HH:MM` wall-clock start, or null for an untimed task. */
  time: Hm | null
  category: Category
  /**
   * Minutes before `time` to remind, longest first. Empty = no reminder. Requires `time`.
   *
   * A list rather than a single value: one task legitimately wants more than one nudge, and
   * modelling that as "the reminder" forced a choice between warning early and warning usefully.
   */
  remindLeads: readonly number[]
  repeat: Repeat
  /** First day the task applies. For `once`, the only day. */
  startDate: Ymd
  /** Last day a repeating task applies, inclusive. null = open-ended. */
  endDate: Ymd | null
  createdAt: string
  updatedAt: string
}

/**
 * Which days a task is ticked off.
 *
 * v1 stored this as an array on the task and capped it with `.slice(-60)` on every write, so a
 * daily task silently and permanently lost its history past 60 entries — and because the cap was
 * applied on write but not on read, every render was O(tasks x completions). Completions are rows
 * in their own table now; this is just the in-memory projection of them for one view.
 */
export type CompletionSet = ReadonlySet<string>

/**
 * Completions are identified by task AND day, because one repeating task is ticked off
 * independently on each day it occurs.
 */
export const completionKey = (taskId: string, day: Ymd): string => `${taskId}\u0000${day}`

export const isCompleted = (done: CompletionSet, taskId: string, day: Ymd): boolean =>
  done.has(completionKey(taskId, day))

export function completionSetFrom(rows: ReadonlyArray<{ task_id: string; done_on: string }>): Set<string> {
  const s = new Set<string>()
  for (const r of rows) s.add(completionKey(r.task_id, r.done_on))
  return s
}

/** A task on a particular day. The pair the UI actually renders. */
export interface Occurrence {
  task: Task
  day: Ymd
  done: boolean
}

/* ------------------------------------------------------------------ */
/* Recurrence                                                          */
/* ------------------------------------------------------------------ */

export function occursOn(task: Task, day: Ymd): boolean {
  if (!isYmd(day) || !isYmd(task.startDate)) return false
  if (diffDays(task.startDate, day) < 0) return false
  if (task.endDate && diffDays(task.endDate, day) > 0) return false

  switch (task.repeat) {
    case 'once':
      return task.startDate === day
    case 'daily':
      return true
    case 'weekdays':
      return isWeekday(day)
    default:
      return false
  }
}

/** The next day on or after `from` on which `task` occurs, within `limitDays`. */
export function nextOccurrence(task: Task, from: Ymd, limitDays = 370): Ymd | null {
  let day = diffDays(from, task.startDate) > 0 ? task.startDate : from
  for (let i = 0; i <= limitDays; i++) {
    if (occursOn(task, day)) return day
    if (task.repeat === 'once') return null
    if (task.endDate && diffDays(task.endDate, day) > 0) return null
    day = addDays(day, 1)
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Ordering and grouping                                               */
/* ------------------------------------------------------------------ */

/** Untimed tasks sort after every timed one. */
export function compareTasks(a: Task, b: Task): number {
  const am = minutesOfDay(a.time)
  const bm = minutesOfDay(b.time)
  if (am !== bm) {
    if (am === null) return 1
    if (bm === null) return -1
    return am - bm
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export const DAY_PARTS = ['morning', 'afternoon', 'evening', 'anytime'] as const
export type DayPart = (typeof DAY_PARTS)[number]

export const DAY_PART_LABELS: Record<DayPart, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  anytime: 'Any time',
}

const NOON = 12 * 60
const EVENING = 17 * 60

export function dayPartOf(task: Task): DayPart {
  const m = minutesOfDay(task.time)
  if (m === null) return 'anytime'
  if (m < NOON) return 'morning'
  if (m < EVENING) return 'afternoon'
  return 'evening'
}

export function tasksForDay(tasks: readonly Task[], day: Ymd): Task[] {
  return tasks.filter((t) => occursOn(t, day)).sort(compareTasks)
}

export function groupByDayPart(tasks: readonly Task[]): Array<{ part: DayPart; label: string; tasks: Task[] }> {
  return DAY_PARTS.map((part) => ({
    part,
    label: DAY_PART_LABELS[part],
    tasks: tasks.filter((t) => dayPartOf(t) === part),
  })).filter((g) => g.tasks.length > 0)
}

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

export interface DayProgress {
  total: number
  done: number
  remaining: number
  percent: number
}

export function progressFor(tasks: readonly Task[], day: Ymd, done: CompletionSet): DayProgress {
  const total = tasks.length
  const doneCount = tasks.reduce((n, t) => n + (isCompleted(done, t.id, day) ? 1 : 0), 0)
  return {
    total,
    done: doneCount,
    remaining: total - doneCount,
    percent: total === 0 ? 0 : Math.round((doneCount / total) * 100),
  }
}

/** The next not-yet-done timed task at or after `nowMinutes`, for the "Next up" line. */
export function nextUp(tasks: readonly Task[], day: Ymd, done: CompletionSet, nowMinutes: number): Task | null {
  for (const t of tasks) {
    if (isCompleted(done, t.id, day)) continue
    const m = minutesOfDay(t.time)
    if (m === null || m < nowMinutes) continue
    return t
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Reminders                                                           */
/* ------------------------------------------------------------------ */

export const hasReminder = (t: Task): boolean => t.time !== null && t.remindLeads.length > 0

/**
 * The exact instant a task's reminder for `day` should fire.
 *
 * v1 compared minutes-within-the-day: `at = mins(t.time) - t.remind`, then
 * `nm >= at && nm - at <= 15`. For an 00:30 task with a 60-minute lead `at` is -30, which is not a
 * time of day at all — that reminder could never fire correctly. Working in absolute instants
 * removes the whole class: a lead that crosses midnight simply lands on the previous day, and the
 * comparison is a subtraction of two timestamps.
 */
export function reminderInstant(
  task: Task,
  day: Ymd,
  timeZone: string,
  lead: number,
): Date | null {
  if (task.time === null) return null
  if (!task.remindLeads.includes(lead)) return null
  if (!occursOn(task, day)) return null
  const start = zonedTimeToUtc(day, task.time, timeZone)
  return new Date(start.getTime() - lead * 60_000)
}

export interface DueReminder {
  task: Task
  /** The civil day whose occurrence this reminder belongs to. */
  day: Ymd
  /** Which lead fired this one. Part of its identity: T-30 and T-10 are separate reminders. */
  lead: number
  firesAt: Date
  /** Stable identity for "we already showed this one". */
  key: string
}

/**
 * Identity of a single reminder firing.
 *
 * v1 keyed this `${id}|${time}|${remind}`, so editing a task's time or lead minted a brand new key
 * and re-fired a reminder the user had already seen and dismissed. Identity is the occurrence —
 * this task, this day — and nothing else. Rescheduling is handled by clearing the record
 * explicitly when the schedule changes, not by accidentally changing the key.
 */
export const reminderKey = (taskId: string, day: Ymd, lead: number): string =>
  `${taskId}@${day}#${lead}`

/**
 * Every reminder that became due in `(now - windowMs, now]`.
 *
 * The window exists so a reminder is not lost when the tab was backgrounded or the scheduler ran
 * late, and is bounded so that reopening the app after a week does not dump a week of stale
 * reminders on the user. Days either side of today are scanned because a lead time can push a
 * firing instant onto the previous civil day, and a late-evening scheduler run can reach
 * tomorrow's early reminder.
 */
export function dueReminders(opts: {
  tasks: readonly Task[]
  done: CompletionSet
  today: Ymd
  now: Date
  timeZone: string
  windowMs: number
  alreadyFired?: ReadonlySet<string>
}): DueReminder[] {
  const { tasks, done, today, now, timeZone, windowMs, alreadyFired } = opts
  const out: DueReminder[] = []
  const nowMs = now.getTime()

  for (const task of tasks) {
    if (!hasReminder(task)) continue
    for (const offset of [-1, 0, 1]) {
      const day = addDays(today, offset)
      if (!occursOn(task, day)) continue
      if (isCompleted(done, task.id, day)) continue

      // Each lead is its own reminder with its own identity. Ticking the task off between T-30
      // and T-10 suppresses the second one, which is the behaviour the completion check above
      // already gives for free.
      for (const lead of task.remindLeads) {
        const firesAt = reminderInstant(task, day, timeZone, lead)
        if (!firesAt) continue

        const age = nowMs - firesAt.getTime()
        if (age < 0 || age > windowMs) continue

        const key = reminderKey(task.id, day, lead)
        if (alreadyFired?.has(key)) continue

        out.push({ task, day, lead, firesAt, key })
      }
    }
  }

  return out.sort((a, b) => a.firesAt.getTime() - b.firesAt.getTime())
}

/* ------------------------------------------------------------------ */
/* Normalisation of untrusted rows                                     */
/* ------------------------------------------------------------------ */

/** Accept "HH:MM" or Postgres's "HH:MM:SS[.ffffff]"; reject anything else. */
export function normaliseTime(v: unknown): Hm | null {
  if (typeof v !== 'string' || v === '') return null
  const hm = v.length > 5 ? v.slice(0, 5) : v
  return isHm(hm) ? (hm as Hm) : null
}

/**
 * Coerce a row from the database into a Task, or reject it.
 *
 * v1's `norm()` coerced every bad value to a default and then wrote the coerced row straight back,
 * so a single malformed field silently and permanently rewrote the user's data. This returns null
 * instead: a row that does not make sense is surfaced as a problem rather than quietly repaired.
 */
export function taskFromRow(row: unknown): Task | null {
  if (typeof row !== 'object' || row === null) return null
  const r = row as Record<string, unknown>

  const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : null
  const title = typeof r.title === 'string' ? r.title.trim() : null
  const startDate = isYmd(r.start_date) ? (r.start_date as Ymd) : null
  if (!id || !title || !startDate) return null

  // Postgres `time without time zone` comes back as "HH:MM:SS" (and "HH:MM:SS.ffffff" when a
  // precision is set). The model carries minute resolution only, so narrow it here rather than
  // letting two shapes of the same value circulate.
  const time = normaliseTime(r.start_time)

  /*
   * `remind_leads` is smallint[]. The supabase-js client hands arrays back as arrays, but a row
   * that predates the column, or one fetched through a view that stringified it, will not —
   * so the shape is checked rather than assumed. Unknown leads are dropped individually instead
   * of rejecting the whole row: a task with one stale lead value is still a usable task.
   */
  const remindLeads = normaliseLeads(
    Array.isArray(r.remind_leads)
      ? r.remind_leads
      : typeof r.remind_leads === 'string'
        ? r.remind_leads.replace(/^\{|\}$/g, '').split(',').filter(Boolean)
        : [],
  )

  return {
    id,
    title: title.slice(0, TITLE_MAX),
    details: typeof r.details === 'string' ? r.details.slice(0, DETAILS_MAX) : '',
    time,
    category: isCategory(r.category) ? r.category : 'work',
    // A reminder without a time can never fire; drop it rather than keep a dangling setting.
    remindLeads: time === null ? [] : remindLeads,
    repeat: isRepeat(r.repeat) ? r.repeat : 'once',
    startDate,
    endDate: isYmd(r.end_date) ? (r.end_date as Ymd) : null,
    createdAt: typeof r.created_at === 'string' ? r.created_at : '',
    updatedAt: typeof r.updated_at === 'string' ? r.updated_at : '',
  }
}
