import { describe, it, expect } from 'vitest'
import {
  addMonths,
  daysInMonth,
  firstOfMonth,
  intensityOf,
  lastOfMonth,
  leadingBlanks,
  monthOf,
  monthsBetween,
  sameMonth,
  summariseRange,
  totalsOf,
} from '../lib/domain/history'
import { completionKey, type CompletionSet, type Task } from '../lib/domain/task'

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Team stand-up',
    details: '',
    time: '09:15',
    category: 'work',
    remindLeads: [5],
    repeat: 'once',
    startDate: '2026-12-10',
    endDate: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  }
}

const doneOn = (...keys: Array<[string, string]>): CompletionSet =>
  new Set(keys.map(([id, day]) => completionKey(id, day)))

describe('month arithmetic', () => {
  it('counts the days of every month', () => {
    expect(daysInMonth(2026, 1)).toBe(31)
    expect(daysInMonth(2026, 4)).toBe(30)
    expect(daysInMonth(2026, 2)).toBe(28)
  })

  it('applies the full Gregorian leap rule, not just the fourth-year one', () => {
    expect(daysInMonth(2024, 2)).toBe(29)
    expect(daysInMonth(2000, 2)).toBe(29) // divisible by 400 -- leap
    expect(daysInMonth(1900, 2)).toBe(28) // divisible by 100 but not 400 -- not leap
    expect(daysInMonth(2100, 2)).toBe(28)
  })

  it('bounds a month', () => {
    expect(firstOfMonth({ year: 2026, month: 2 })).toBe('2026-02-01')
    expect(lastOfMonth({ year: 2026, month: 2 })).toBe('2026-02-28')
    expect(lastOfMonth({ year: 2024, month: 2 })).toBe('2024-02-29')
  })

  it('crosses year boundaries in both directions', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(addMonths({ year: 2026, month: 6 }, -18)).toEqual({ year: 2024, month: 12 })
    expect(addMonths({ year: 2026, month: 6 }, 30)).toEqual({ year: 2028, month: 12 })
  })

  it('round-trips through addMonths', () => {
    for (let n = -36; n <= 36; n++) {
      const start = { year: 2026, month: 7 }
      expect(addMonths(addMonths(start, n), -n)).toEqual(start)
    }
  })

  it('reads a month off a date and compares two', () => {
    expect(monthOf('2026-12-17')).toEqual({ year: 2026, month: 12 })
    expect(sameMonth({ year: 2026, month: 12 }, monthOf('2026-12-01'))).toBe(true)
    expect(sameMonth({ year: 2026, month: 12 }, monthOf('2027-12-01'))).toBe(false)
  })
})

describe('leadingBlanks', () => {
  // 2026-12-01 is a Tuesday. Monday-first, a Tuesday start leaves one blank.
  it('pads a Monday-first grid', () => {
    expect(leadingBlanks({ year: 2026, month: 12 })).toBe(1)
  })

  it('pads a Sunday-first grid differently for the same month', () => {
    expect(leadingBlanks({ year: 2026, month: 12 }, 0)).toBe(2)
  })

  it('never pads a full week', () => {
    for (let y = 2024; y <= 2030; y++) {
      for (let m = 1; m <= 12; m++) {
        const n = leadingBlanks({ year: y, month: m })
        expect(n).toBeGreaterThanOrEqual(0)
        expect(n).toBeLessThanOrEqual(6)
      }
    }
  })
})

describe('summariseRange', () => {
  it('returns one entry per day, inclusive of both ends', () => {
    const days = summariseRange({
      tasks: [],
      done: new Set(),
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(days).toHaveLength(31)
    expect(days.at(0)?.day).toBe('2026-12-01')
    expect(days.at(-1)?.day).toBe('2026-12-31')
  })

  it('returns nothing when the range runs backwards', () => {
    expect(
      summariseRange({ tasks: [], done: new Set(), from: '2026-12-31', to: '2026-12-01' }),
    ).toEqual([])
  })

  it('counts a one-off task on its own day only', () => {
    const days = summariseRange({
      tasks: [task({ startDate: '2026-12-10' })],
      done: new Set(),
      from: '2026-12-09',
      to: '2026-12-11',
    })
    expect(days.map((d) => d.total)).toEqual([0, 1, 0])
  })

  it('expands a repeat across the month', () => {
    const days = summariseRange({
      tasks: [task({ repeat: 'daily', startDate: '2026-12-01' })],
      done: doneOn(['t1', '2026-12-02'], ['t1', '2026-12-03']),
      from: '2026-12-01',
      to: '2026-12-05',
    })
    expect(days.map((d) => d.total)).toEqual([1, 1, 1, 1, 1])
    expect(days.map((d) => d.done)).toEqual([0, 1, 1, 0, 0])
  })

  it('stops at the task end date', () => {
    const days = summariseRange({
      tasks: [task({ repeat: 'daily', startDate: '2026-12-01', endDate: '2026-12-02' })],
      done: new Set(),
      from: '2026-12-01',
      to: '2026-12-04',
    })
    expect(days.map((d) => d.total)).toEqual([1, 1, 0, 0])
  })

  it('does not credit a completion recorded on a day the task does not occur', () => {
    // A stale row -- the task was moved after it was ticked. It must not inflate another day.
    const days = summariseRange({
      tasks: [task({ startDate: '2026-12-10' })],
      done: doneOn(['t1', '2026-12-09']),
      from: '2026-12-09',
      to: '2026-12-10',
    })
    expect(days.map((d) => d.done)).toEqual([0, 0])
  })

  it('caps the number of days it will walk', () => {
    // The guard that stops ?m= from being turned into a forty-thousand-day scan.
    const days = summariseRange({
      tasks: [],
      done: new Set(),
      from: '1900-01-01',
      to: '2200-01-01',
    })
    expect(days).toHaveLength(400)
  })

  it('honours an explicit cap', () => {
    const days = summariseRange({
      tasks: [],
      done: new Set(),
      from: '2026-12-01',
      to: '2026-12-31',
      cap: 7,
    })
    expect(days).toHaveLength(7)
  })
})

describe('totalsOf', () => {
  it('is all zeroes for an empty month, with no division by zero', () => {
    expect(totalsOf([])).toEqual({
      total: 0,
      done: 0,
      percent: 0,
      activeDays: 0,
      perfectDays: 0,
    })
  })

  it('counts only days that had something planned as active', () => {
    const t = totalsOf([
      { day: '2026-12-01', total: 0, done: 0 },
      { day: '2026-12-02', total: 2, done: 2 },
      { day: '2026-12-03', total: 4, done: 1 },
    ])
    expect(t).toEqual({ total: 6, done: 3, percent: 50, activeDays: 2, perfectDays: 1 })
  })

  it('does not call an empty day a perfect one', () => {
    const t = totalsOf([{ day: '2026-12-01', total: 0, done: 0 }])
    expect(t.perfectDays).toBe(0)
  })
})

describe('intensityOf', () => {
  it('separates nothing-planned from nothing-done', () => {
    expect(intensityOf({ day: '2026-12-01', total: 0, done: 0 })).toBe(0)
    expect(intensityOf({ day: '2026-12-01', total: 3, done: 0 })).toBe(1)
  })

  it('bands partial progress and reserves the top band for a cleared day', () => {
    expect(intensityOf({ day: '2026-12-01', total: 4, done: 1 })).toBe(2)
    expect(intensityOf({ day: '2026-12-01', total: 4, done: 2 })).toBe(3)
    expect(intensityOf({ day: '2026-12-01', total: 4, done: 3 })).toBe(3)
    expect(intensityOf({ day: '2026-12-01', total: 4, done: 4 })).toBe(4)
  })
})

describe('monthsBetween', () => {
  it('is inclusive at both ends and ordered oldest first', () => {
    const got = monthsBetween({ year: 2026, month: 11 }, { year: 2027, month: 1 })
    expect(got).toEqual([
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ])
  })

  it('returns a single month when both ends match', () => {
    expect(monthsBetween({ year: 2026, month: 5 }, { year: 2026, month: 5 })).toEqual([
      { year: 2026, month: 5 },
    ])
  })

  it('returns nothing when the range runs backwards', () => {
    expect(monthsBetween({ year: 2027, month: 1 }, { year: 2026, month: 1 })).toEqual([])
  })

  it('caps by dropping the oldest months, keeping the newest', () => {
    const got = monthsBetween({ year: 1990, month: 1 }, { year: 2026, month: 12 }, 5)
    expect(got).toHaveLength(5)
    expect(got.at(-1)).toEqual({ year: 2026, month: 12 })
    expect(got.at(0)).toEqual({ year: 2026, month: 8 })
  })
})
