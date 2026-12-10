import { describe, it, expect } from 'vitest'
import {
  addDays,
  describeRelativeDay,
  diffDays,
  hmFromMinutes,
  isValidTimeZone,
  isWeekend,
  isYmd,
  makeYmd,
  minutesOfDay,
  nowMinutesIn,
  parseHm,
  parseYmd,
  todayIn,
  weekdayOf,
  zonedTimeToUtc,
} from '../lib/domain/date'

describe('civil date round-tripping', () => {
  it('round-trips a wide range of dates exactly', () => {
    for (let n = -40_000; n < 40_000; n += 37) {
      const ymd = addDays('1970-01-01', n)
      expect(diffDays('1970-01-01', ymd)).toBe(n)
    }
  })

  it('handles leap days', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDays('2023-02-28', 1)).toBe('2023-03-01')
    // 1900 was not a leap year; 2000 was.
    expect(addDays('1900-02-28', 1)).toBe('1900-03-01')
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29')
  })

  it('crosses year and century boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('1999-12-31', 1)).toBe('2000-01-01')
  })
})

describe('parseYmd rejects impossible dates', () => {
  it('rejects dates that would silently roll over in a Date constructor', () => {
    // `new Date(2025, 1, 30)` silently becomes 2 March. These must be rejected instead.
    expect(parseYmd('2025-02-30')).toBeNull()
    expect(parseYmd('2025-04-31')).toBeNull()
    expect(parseYmd('2023-02-29')).toBeNull()
    expect(parseYmd('2025-13-01')).toBeNull()
    expect(parseYmd('2025-00-10')).toBeNull()
    expect(parseYmd('2025-01-00')).toBeNull()
  })

  it('rejects malformed input and non-strings', () => {
    for (const bad of ['', '2025-1-1', '25-01-01', 'yesterday', null, undefined, 42, {}, []]) {
      expect(isYmd(bad)).toBe(false)
    }
  })

  it('accepts real dates', () => {
    expect(parseYmd('2024-02-29')).toEqual({ y: 2024, m: 2, d: 29 })
    expect(isYmd('2026-12-10')).toBe(true)
  })
})

describe('day difference is immune to DST', () => {
  // The v1 bug: Math.round((a - b) / 864e5) on local Dates. In a zone that springs forward, the
  // calendar day spanning the transition is 23 hours, so the quotient is 0.958 and rounds to 1 --
  // but the day *after* a 25-hour autumn day gives 1.042. Rounding hid it most of the time and
  // produced an off-by-one at the edges. Civil arithmetic cannot express the error at all.
  it('reports exactly one day across a spring-forward boundary', () => {
    expect(diffDays('2026-03-28', '2026-03-29')).toBe(1) // EU spring forward
    expect(diffDays('2026-03-07', '2026-03-08')).toBe(1) // US spring forward
  })

  it('reports exactly one day across an autumn fall-back boundary', () => {
    expect(diffDays('2026-10-24', '2026-10-25')).toBe(1)
    expect(diffDays('2026-10-31', '2026-11-01')).toBe(1)
  })

  it('is antisymmetric', () => {
    expect(diffDays('2026-03-29', '2026-03-28')).toBe(-1)
    expect(diffDays('2026-12-10', '2026-12-10')).toBe(0)
  })
})

describe('weekday calculation', () => {
  it('knows the weekday of known dates', () => {
    expect(weekdayOf('1970-01-01')).toBe(4) // Thursday
    expect(weekdayOf('2026-12-10')).toBe(4) // Thursday
    expect(weekdayOf('2026-12-12')).toBe(6) // Saturday
    expect(weekdayOf('2026-12-13')).toBe(0) // Sunday
  })

  it('classifies weekends as exactly Saturday and Sunday', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 14; i++) {
      const day = addDays('2026-12-07', i)
      if (isWeekend(day)) seen.add(weekdayOf(day))
    }
    expect([...seen].sort()).toEqual([0, 6])
  })

  it('never produces a negative weekday for pre-epoch dates', () => {
    for (let i = 0; i < 14; i++) {
      const w = weekdayOf(addDays('1960-01-01', i))
      expect(w).toBeGreaterThanOrEqual(0)
      expect(w).toBeLessThanOrEqual(6)
    }
  })
})

describe('time of day', () => {
  it('parses valid 24-hour times', () => {
    expect(parseHm('00:00')).toEqual({ hh: 0, mm: 0 })
    expect(parseHm('23:59')).toEqual({ hh: 23, mm: 59 })
    expect(minutesOfDay('09:15')).toBe(555)
  })

  it('rejects out-of-range and malformed times', () => {
    for (const bad of ['24:00', '23:60', '9:15', '0915', '', null, undefined, 915]) {
      expect(parseHm(bad)).toBeNull()
    }
    expect(minutesOfDay(null)).toBeNull()
  })

  it('round-trips minutes to HH:MM', () => {
    for (let m = 0; m < 1440; m += 7) {
      expect(minutesOfDay(hmFromMinutes(m))).toBe(m)
    }
  })
})

describe('timezone boundary', () => {
  it('validates IANA zone names', () => {
    expect(isValidTimeZone('Africa/Lagos')).toBe(true)
    expect(isValidTimeZone('UTC')).toBe(true)
    expect(isValidTimeZone('Not/AZone')).toBe(false)
    expect(isValidTimeZone('')).toBe(false)
    expect(isValidTimeZone(null)).toBe(false)
  })

  it('resolves a wall-clock time to the right UTC instant in a fixed-offset zone', () => {
    // Africa/Lagos is UTC+1 year round, so 09:15 local is 08:15Z.
    const utc = zonedTimeToUtc('2026-12-10', '09:15', 'Africa/Lagos')
    expect(utc.toISOString()).toBe('2026-12-10T08:15:00.000Z')
  })

  it('applies the correct offset either side of a DST transition', () => {
    // Europe/London: UTC+0 in winter, UTC+1 in summer.
    expect(zonedTimeToUtc('2026-01-15', '12:00', 'Europe/London').toISOString())
      .toBe('2026-01-15T12:00:00.000Z')
    expect(zonedTimeToUtc('2026-07-15', '12:00', 'Europe/London').toISOString())
      .toBe('2026-07-15T11:00:00.000Z')
  })

  it('agrees with partsInZone on what day it is', () => {
    // 23:30 UTC is already the next day in Lagos (UTC+1).
    const instant = new Date('2026-12-10T23:30:00Z')
    expect(todayIn('Africa/Lagos', instant)).toBe('2026-12-11')
    expect(todayIn('UTC', instant)).toBe('2026-12-10')
    // ...and still the previous day in New York (UTC-5).
    expect(todayIn('America/New_York', instant)).toBe('2026-12-10')
  })

  it('reports minutes since midnight in the target zone, with midnight as 0 not 1440', () => {
    expect(nowMinutesIn('UTC', new Date('2026-12-10T00:00:00Z'))).toBe(0)
    expect(nowMinutesIn('UTC', new Date('2026-12-10T13:45:00Z'))).toBe(825)
    expect(nowMinutesIn('Africa/Lagos', new Date('2026-12-10T23:00:00Z'))).toBe(0)
  })
})

describe('relative day description', () => {
  it('names the near days', () => {
    expect(describeRelativeDay('2026-12-10', '2026-12-10')).toBe('Today')
    expect(describeRelativeDay('2026-12-11', '2026-12-10')).toBe('Tomorrow')
    expect(describeRelativeDay('2026-12-09', '2026-12-10')).toBe('Yesterday')
  })

  it('stays correct across a DST boundary', () => {
    expect(describeRelativeDay('2026-03-29', '2026-03-28')).toBe('Tomorrow')
    expect(describeRelativeDay('2026-10-25', '2026-10-26')).toBe('Yesterday')
  })
})

describe('makeYmd', () => {
  it('zero-pads consistently', () => {
    expect(makeYmd(2026, 1, 5)).toBe('2026-01-05')
    expect(makeYmd(999, 12, 31)).toBe('0999-12-31')
  })
})
