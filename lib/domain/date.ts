/**
 * Civil-date arithmetic for the planner.
 *
 * WHY THIS FILE EXISTS (audit finding carried over from v1):
 * v1 computed the gap between two days as `Math.round((d - fromYmd(today)) / 864e5)` on local
 * `Date` objects. Across a DST boundary a "day" is 23 or 25 hours, so that rounding produced the
 * wrong day offset and the header could read "Yesterday" for today. v1 also derived "today" from
 * the browser's local clock in several independent places, so a user travelling, or a server
 * rendering for them, disagreed about which day it was.
 *
 * The fix: a calendar day is a civil date, not a duration. Every day-to-day calculation here is
 * integer arithmetic on (year, month, day) via Howard Hinnant's days-from-civil algorithm, which
 * has no concept of hours and therefore cannot be perturbed by DST, leap seconds or offsets.
 * `Date` and `Intl` appear in exactly two places: deciding what "today" is in a named timezone,
 * and converting a wall-clock time in that timezone to a UTC instant for the push scheduler.
 */

/** A civil date in `YYYY-MM-DD` form. */
export type Ymd = string

/** A wall-clock time of day in `HH:MM` 24-hour form. */
export type Hm = string

export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/
export const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

const floorDiv = (a: number, b: number) => Math.floor(a / b)

/** Days since 1970-01-01 for a proleptic-Gregorian civil date. Exact for all years. */
export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = y - (m <= 2 ? 1 : 0)
  const era = floorDiv(yy >= 0 ? yy : yy - 399, 400)
  const yoe = yy - era * 400 // [0, 399]
  const doy = floorDiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1 // [0, 365]
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy // [0, 146096]
  return era * 146097 + doe - 719468
}

/** Inverse of {@link daysFromCivil}. */
export function civilFromDays(z: number): { y: number; m: number; d: number } {
  const zz = z + 719468
  const era = floorDiv(zz >= 0 ? zz : zz - 146096, 146097)
  const doe = zz - era * 146097 // [0, 146096]
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100)) // [0, 365]
  const mp = floorDiv(5 * doy + 2, 153) // [0, 11]
  const d = doy - floorDiv(153 * mp + 2, 5) + 1 // [1, 31]
  const m = mp + (mp < 10 ? 3 : -9) // [1, 12]
  return { y: y + (m <= 2 ? 1 : 0), m, d }
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function makeYmd(y: number, m: number, d: number): Ymd {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`
}

/**
 * Parse `YYYY-MM-DD`. Returns null for anything malformed OR not a real calendar date
 * (so `2025-02-30` and `2025-13-01` are rejected rather than silently rolling over, which is what
 * `new Date(y, m-1, d)` would have done).
 */
export function parseYmd(s: unknown): { y: number; m: number; d: number } | null {
  if (typeof s !== 'string' || !YMD_RE.test(s)) return null
  const y = Number(s.slice(0, 4))
  const m = Number(s.slice(5, 7))
  const d = Number(s.slice(8, 10))
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const rt = civilFromDays(daysFromCivil(y, m, d))
  if (rt.y !== y || rt.m !== m || rt.d !== d) return null // caught 31 April, 29 Feb in a common year
  return { y, m, d }
}

export const isYmd = (s: unknown): s is Ymd => parseYmd(s) !== null

export function toDayNumber(ymd: Ymd): number {
  const p = parseYmd(ymd)
  if (!p) throw new RangeError(`Not a valid calendar date: ${JSON.stringify(ymd)}`)
  return daysFromCivil(p.y, p.m, p.d)
}

export function fromDayNumber(n: number): Ymd {
  const { y, m, d } = civilFromDays(n)
  return makeYmd(y, m, d)
}

export function addDays(ymd: Ymd, n: number): Ymd {
  return fromDayNumber(toDayNumber(ymd) + n)
}

/** Whole calendar days from `a` to `b`. Positive when `b` is later. DST-proof by construction. */
export function diffDays(a: Ymd, b: Ymd): number {
  return toDayNumber(b) - toDayNumber(a)
}

/** 0 = Sunday … 6 = Saturday. (1970-01-01 was a Thursday.) */
export function weekdayOf(ymd: Ymd): number {
  const n = toDayNumber(ymd)
  return ((n + 4) % 7 + 7) % 7
}

export const SUNDAY = 0
export const SATURDAY = 6

/**
 * v1 wrote `fromYmd(day).getDay() % 6 !== 0`, which is correct (only 0 and 6 are ≡ 0 mod 6) but
 * reads like a bug and silently breaks if the repeat rules ever grow. Stated plainly instead.
 */
export function isWeekend(ymd: Ymd): boolean {
  const w = weekdayOf(ymd)
  return w === SUNDAY || w === SATURDAY
}

export const isWeekday = (ymd: Ymd): boolean => !isWeekend(ymd)

/* ------------------------------------------------------------------ */
/* Time of day                                                         */
/* ------------------------------------------------------------------ */

export function parseHm(s: unknown): { hh: number; mm: number } | null {
  if (typeof s !== 'string') return null
  const m = HM_RE.exec(s)
  if (!m) return null
  return { hh: Number(m[1]), mm: Number(m[2]) }
}

export const isHm = (s: unknown): s is Hm => parseHm(s) !== null

/** Minutes since midnight, or null when there is no time set. */
export function minutesOfDay(time: Hm | null | undefined): number | null {
  const p = parseHm(time)
  return p ? p.hh * 60 + p.mm : null
}

export function hmFromMinutes(total: number): Hm {
  const t = ((total % 1440) + 1440) % 1440
  return `${pad2(Math.floor(t / 60))}:${pad2(t % 60)}`
}

/* ------------------------------------------------------------------ */
/* Timezone boundary — the only place Date and Intl are used           */
/* ------------------------------------------------------------------ */

type Parts = { y: number; m: number; d: number; hh: number; mm: number; ss: number }

const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = FORMATTERS.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    FORMATTERS.set(timeZone, f)
  }
  return f
}

/** Wall-clock parts of `instant` as seen in `timeZone`. */
export function partsInZone(instant: Date, timeZone: string): Parts {
  const got: Record<string, string> = {}
  for (const p of formatterFor(timeZone).formatToParts(instant)) {
    if (p.type !== 'literal') got[p.type] = p.value
  }
  return {
    y: Number(got.year),
    m: Number(got.month),
    d: Number(got.day),
    // h23 still renders midnight as "24" in some ICU versions; normalise it.
    hh: Number(got.hour) % 24,
    mm: Number(got.minute),
    ss: Number(got.second),
  }
}

/** True if `tz` is an IANA zone this runtime understands. */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** The civil date it currently is in `timeZone`. This is the app's single definition of "today". */
export function todayIn(timeZone: string, now: Date = new Date()): Ymd {
  const p = partsInZone(now, timeZone)
  return makeYmd(p.y, p.m, p.d)
}

/** Minutes since midnight it currently is in `timeZone`. */
export function nowMinutesIn(timeZone: string, now: Date = new Date()): number {
  const p = partsInZone(now, timeZone)
  return p.hh * 60 + p.mm
}

/**
 * The UTC instant at which wall-clock `time` on civil date `ymd` occurs in `timeZone`.
 *
 * Needed by the push scheduler, which runs on a server in UTC and must decide whether a user's
 * 09:15 has arrived. Two-pass offset resolution: guess, measure the error the zone introduces,
 * correct, then measure once more to settle DST transitions.
 *
 * Caveat, deliberate and documented: during a spring-forward gap the requested wall time does not
 * exist. This returns the instant just after the gap, which is the behaviour a reminder wants
 * (fire as soon as that clock time would have passed) rather than throwing.
 */
export function zonedTimeToUtc(ymd: Ymd, time: Hm, timeZone: string): Date {
  const date = parseYmd(ymd)
  const hm = parseHm(time)
  if (!date || !hm) throw new RangeError(`Bad date/time: ${ymd} ${time}`)

  const wanted = Date.UTC(date.y, date.m - 1, date.d, hm.hh, hm.mm, 0)
  let guess = wanted
  for (let i = 0; i < 2; i++) {
    const p = partsInZone(new Date(guess), timeZone)
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss)
    const offset = seen - guess
    const next = wanted - offset
    if (next === guess) break
    guess = next
  }
  return new Date(guess)
}

/* ------------------------------------------------------------------ */
/* Presentation                                                        */
/* ------------------------------------------------------------------ */

/**
 * v1 hardcoded am/pm in `hm()` and `en-GB` in two `toLocaleDateString` calls, so the app was
 * half-localised: British date order with American clock conventions, regardless of the user.
 * Formatting is a presentation concern — it takes the locale, and the default is the viewer's.
 */
export function formatTimeOfDay(time: Hm | null | undefined, locale?: string): string {
  const p = parseHm(time)
  if (!p) return 'Any time'
  // A fixed reference date; only the time part is rendered.
  const d = new Date(Date.UTC(2000, 0, 1, p.hh, p.mm))
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(d)
}

export function formatDayLong(ymd: Ymd, locale?: string): string {
  const p = parseYmd(ymd)
  if (!p) return ''
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d))
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)
}

export function formatWeekday(ymd: Ymd, locale?: string): string {
  const p = parseYmd(ymd)
  if (!p) return ''
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d))
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(d)
}

/** "Today" / "Tomorrow" / "In 3 days" / "4 days ago", relative to `today`. */
export function describeRelativeDay(ymd: Ymd, today: Ymd, locale?: string): string {
  const n = diffDays(today, ymd)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(n, 'day')
  } catch {
    return n > 0 ? `In ${n} days` : `${-n} days ago`
  }
}
