import { describe, it, expect } from 'vitest'
import {
  remindersLabel,
  normaliseLeads,
  MAX_REMIND_LEADS,
  DEFAULT_REMIND_LEADS,
  type Task,
  completionKey,
  compareTasks,
  dayPartOf,
  dueReminders,
  groupByDayPart,
  isCategory,
  isCompleted,
  isRepeat,
  isReminderLead,
  nextOccurrence,
  nextUp,
  occursOn,
  progressFor,
  reminderInstant,
  reminderKey,
  taskFromRow,
  tasksForDay,
} from '../lib/domain/task'

const TZ = 'Africa/Lagos' // UTC+1, no DST — keeps instant assertions readable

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

describe('vocabulary guards reject prototype keys', () => {
  // The v1 bug: `CATS[d.cat] ? d.cat : 'work'`. Looking up "constructor" on a plain object literal
  // walks the prototype chain, returns Object's constructor, and passes the truthiness check --
  // so the value survived validation and was later written into markup unescaped.
  const PROTO_KEYS = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf']

  it('rejects inherited keys as categories', () => {
    for (const k of PROTO_KEYS) expect(isCategory(k)).toBe(false)
    expect(isCategory('work')).toBe(true)
  })

  it('rejects inherited keys as repeat rules', () => {
    for (const k of PROTO_KEYS) expect(isRepeat(k)).toBe(false)
    expect(isRepeat('weekdays')).toBe(true)
  })

  it('rejects non-member reminder leads', () => {
    for (const bad of [-1, 7, 1.5, NaN, Infinity, '10']) expect(isReminderLead(bad)).toBe(false)
    expect(isReminderLead(10)).toBe(true)
    expect(isReminderLead(0)).toBe(true)
  })
})

describe('taskFromRow', () => {
  const row = {
    id: 'abc',
    title: '  Stand-up  ',
    details: 'Daily sync',
    start_time: '09:15:00',
    category: 'work',
    remind_leads: [5],
    repeat: 'weekdays',
    start_date: '2026-12-10',
    end_date: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  }

  it('maps a well-formed row and trims the title', () => {
    const t = taskFromRow(row)
    expect(t?.title).toBe('Stand-up')
    expect(t?.repeat).toBe('weekdays')
    expect(t?.remindLeads).toEqual([5])
  })

  it('rejects rows with no id, title or start date rather than inventing defaults', () => {
    expect(taskFromRow({ ...row, id: '' })).toBeNull()
    expect(taskFromRow({ ...row, title: '   ' })).toBeNull()
    expect(taskFromRow({ ...row, start_date: 'not-a-date' })).toBeNull()
    expect(taskFromRow({ ...row, start_date: '2025-02-30' })).toBeNull()
    expect(taskFromRow(null)).toBeNull()
    expect(taskFromRow('nope')).toBeNull()
  })

  it('neutralises hostile enum values instead of trusting them', () => {
    const t = taskFromRow({ ...row, category: 'constructor', repeat: '__proto__' })
    expect(t?.category).toBe('work')
    expect(t?.repeat).toBe('once')
  })

  it('drops reminders that have no time to hang off', () => {
    const t = taskFromRow({ ...row, start_time: null, remind_leads: [30, 10] })
    expect(t?.time).toBeNull()
    expect(t?.remindLeads).toEqual([])
  })

  it('drops an out-of-range lead but keeps the valid ones beside it', () => {
    // Rejecting the whole row would lose a usable task over one bad value.
    expect(taskFromRow({ ...row, remind_leads: [30, 9999, 10] })?.remindLeads).toEqual([30, 10])
    expect(taskFromRow({ ...row, remind_leads: [9999] })?.remindLeads).toEqual([])
  })

  it('reads the Postgres array literal, not just a parsed array', () => {
    // A row fetched through something that stringifies arrays still has to map.
    expect(taskFromRow({ ...row, remind_leads: '{30,10}' })?.remindLeads).toEqual([30, 10])
    expect(taskFromRow({ ...row, remind_leads: '{}' })?.remindLeads).toEqual([])
  })

  it('de-duplicates and orders leads longest-first', () => {
    expect(taskFromRow({ ...row, remind_leads: [10, 30, 10] })?.remindLeads).toEqual([30, 10])
  })
})

describe('occursOn', () => {
  it('matches a one-off task only on its own day', () => {
    const t = task({ repeat: 'once', startDate: '2026-12-10' })
    expect(occursOn(t, '2026-12-10')).toBe(true)
    expect(occursOn(t, '2026-12-11')).toBe(false)
    expect(occursOn(t, '2026-12-09')).toBe(false)
  })

  it('matches a daily task every day from its start', () => {
    const t = task({ repeat: 'daily', startDate: '2026-12-10' })
    expect(occursOn(t, '2026-12-09')).toBe(false)
    for (let i = 0; i < 10; i++) expect(occursOn(t, `2026-12-${10 + i}`)).toBe(true)
  })

  it('matches a weekdays task on Mon-Fri only', () => {
    const t = task({ repeat: 'weekdays', startDate: '2026-12-07' }) // a Monday
    expect(occursOn(t, '2026-12-11')).toBe(true) // Friday
    expect(occursOn(t, '2026-12-12')).toBe(false) // Saturday
    expect(occursOn(t, '2026-12-13')).toBe(false) // Sunday
    expect(occursOn(t, '2026-12-14')).toBe(true) // Monday
  })

  it('honours an end date', () => {
    const t = task({ repeat: 'daily', startDate: '2026-12-10', endDate: '2026-12-12' })
    expect(occursOn(t, '2026-12-12')).toBe(true)
    expect(occursOn(t, '2026-12-13')).toBe(false)
  })

  it('returns false for a malformed day rather than throwing', () => {
    expect(occursOn(task(), 'not-a-day')).toBe(false)
  })
})

describe('nextOccurrence', () => {
  it('skips the weekend for a weekdays task', () => {
    const t = task({ repeat: 'weekdays', startDate: '2026-12-07' })
    expect(nextOccurrence(t, '2026-12-12')).toBe('2026-12-14') // Sat -> Mon
  })

  it('returns the start date when asked from before it', () => {
    const t = task({ repeat: 'daily', startDate: '2026-12-20' })
    expect(nextOccurrence(t, '2026-12-10')).toBe('2026-12-20')
  })

  it('returns null for a past one-off', () => {
    expect(nextOccurrence(task({ repeat: 'once', startDate: '2026-12-01' }), '2026-12-10')).toBeNull()
  })

  it('returns null past an end date', () => {
    const t = task({ repeat: 'daily', startDate: '2026-12-01', endDate: '2026-12-05' })
    expect(nextOccurrence(t, '2026-12-10')).toBeNull()
  })
})

describe('ordering and grouping', () => {
  it('sorts timed tasks by time and puts untimed ones last', () => {
    const list = [
      task({ id: 'c', time: null }),
      task({ id: 'b', time: '13:00' }),
      task({ id: 'a', time: '08:30' }),
    ]
    expect([...list].sort(compareTasks).map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })

  it('breaks ties by creation time, then id, so order is stable', () => {
    const list = [
      task({ id: 'z', time: '09:00', createdAt: '2026-12-01T00:00:01.000Z' }),
      task({ id: 'a', time: '09:00', createdAt: '2026-12-01T00:00:00.000Z' }),
    ]
    expect([...list].sort(compareTasks).map((t) => t.id)).toEqual(['a', 'z'])
  })

  it('assigns day parts at the documented boundaries', () => {
    expect(dayPartOf(task({ time: '11:59' }))).toBe('morning')
    expect(dayPartOf(task({ time: '12:00' }))).toBe('afternoon')
    expect(dayPartOf(task({ time: '16:59' }))).toBe('afternoon')
    expect(dayPartOf(task({ time: '17:00' }))).toBe('evening')
    expect(dayPartOf(task({ time: null }))).toBe('anytime')
  })

  it('omits empty groups', () => {
    const groups = groupByDayPart([task({ time: '08:30' }), task({ id: 't2', time: '09:00' })])
    expect(groups.map((g) => g.part)).toEqual(['morning'])
  })
})

describe('progress and next up', () => {
  const day = '2026-12-10'
  const list = [
    task({ id: 'a', time: '08:30' }),
    task({ id: 'b', time: '13:00' }),
    task({ id: 'c', time: '17:30' }),
  ]

  it('counts completions per task per day', () => {
    const done = new Set([completionKey('a', day)])
    expect(progressFor(list, day, done)).toEqual({ total: 3, done: 1, remaining: 2, percent: 33 })
  })

  it('does not treat a completion on another day as done', () => {
    const done = new Set([completionKey('a', '2026-12-09')])
    expect(isCompleted(done, 'a', day)).toBe(false)
    expect(progressFor(list, day, done).done).toBe(0)
  })

  it('reports 0 percent for an empty day rather than NaN', () => {
    expect(progressFor([], day, new Set())).toEqual({ total: 0, done: 0, remaining: 0, percent: 0 })
  })

  it('finds the next timed task at or after now, skipping completed ones', () => {
    const done = new Set([completionKey('b', day)])
    expect(nextUp(list, day, done, 9 * 60)?.id).toBe('c')
    expect(nextUp(list, day, new Set(), 9 * 60)?.id).toBe('b')
    expect(nextUp(list, day, new Set(), 23 * 60)).toBeNull()
  })
})

describe('reminder instants', () => {
  it('fires the configured number of minutes before the start', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    expect(reminderInstant(t, '2026-12-10', TZ, 5)?.toISOString()).toBe('2026-12-10T08:10:00.000Z')
  })

  it('fires at the start time when the lead is zero', () => {
    const t = task({ time: '13:00', remindLeads: [0] })
    expect(reminderInstant(t, '2026-12-10', TZ, 0)?.toISOString()).toBe('2026-12-10T12:00:00.000Z')
  })

  // The v1 bug: `at = mins(time) - remind` produced -30 for this task, which is not a time of day,
  // and the guard `nm >= at && nm - at <= 15` could then never match correctly.
  it('handles a lead that crosses midnight onto the previous day', () => {
    const t = task({ time: '00:30', remindLeads: [60], startDate: '2026-12-10' })
    const at = reminderInstant(t, '2026-12-10', TZ, 60)
    expect(at?.toISOString()).toBe('2026-12-09T22:30:00.000Z') // 23:30 local on the 9th
  })

  it('returns null when there is no time or no reminder', () => {
    expect(reminderInstant(task({ time: null }), '2026-12-10', TZ, 5)).toBeNull()
    expect(reminderInstant(task({ remindLeads: [] }), '2026-12-10', TZ, 5)).toBeNull()
    // A lead the task does not carry is not its reminder, even if the task has others.
    expect(reminderInstant(task({ remindLeads: [30] }), '2026-12-10', TZ, 10)).toBeNull()
  })

  it('returns null on a day the task does not occur', () => {
    const t = task({ repeat: 'weekdays', startDate: '2026-12-07' })
    expect(reminderInstant(t, '2026-12-12', TZ, 5)).toBeNull()
  })
})

describe('reminder identity is the occurrence, not the schedule', () => {
  // The v1 bug: the key was `${id}|${time}|${remind}`, so editing either field minted a new key
  // and re-fired a reminder the user had already dismissed.
  it('is unchanged when the time is edited', () => {
    expect(reminderKey('t1', '2026-12-10', 10)).toBe(reminderKey('t1', '2026-12-10', 10))
  })

  it('differs per day for a repeating task', () => {
    expect(reminderKey('t1', '2026-12-10', 10)).not.toBe(reminderKey('t1', '2026-12-11', 10))
  })

  it('differs per lead, so T-30 does not suppress T-10', () => {
    expect(reminderKey('t1', '2026-12-10', 30)).not.toBe(reminderKey('t1', '2026-12-10', 10))
  })
})

describe('dueReminders', () => {
  const base = {
    done: new Set<string>(),
    today: '2026-12-10',
    timeZone: TZ,
    windowMs: 15 * 60_000,
  }

  it('returns a reminder that just became due', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    const due = dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:10:30Z') })
    expect(due.map((d) => d.key)).toEqual([reminderKey('t1', '2026-12-10', 5)])
  })

  it('does not fire before the instant arrives', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    expect(dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:09:00Z') })).toEqual([])
  })

  it('still fires inside the catch-up window after a missed tick', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    const due = dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:24:00Z') })
    expect(due).toHaveLength(1)
  })

  it('does not dump stale reminders once the window has passed', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    expect(dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:26:00Z') })).toEqual([])
  })

  it('suppresses a reminder for a task already ticked off that day', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    const done = new Set([completionKey('t1', '2026-12-10')])
    expect(dueReminders({ ...base, done, tasks: [t], now: new Date('2026-12-10T08:10:30Z') })).toEqual([])
  })

  it('suppresses one already recorded as fired', () => {
    const t = task({ time: '09:15', remindLeads: [5] })
    const alreadyFired = new Set([reminderKey('t1', '2026-12-10', 5)])
    const due = dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:10:30Z'), alreadyFired })
    expect(due).toEqual([])
  })

  it("picks up tomorrow's early reminder whose lead lands on today", () => {
    const t = task({ time: '00:30', remindLeads: [60], repeat: 'daily', startDate: '2026-12-01' })
    // 23:30 local on the 10th is the reminder for the 11th's 00:30 occurrence.
    const due = dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T22:30:10Z') })
    expect(due.map((d) => d.day)).toEqual(['2026-12-11'])
  })

  it('orders several due reminders by when they fired', () => {
    const tasks = [
      task({ id: 'late', time: '09:20', remindLeads: [0] }),
      task({ id: 'early', time: '09:10', remindLeads: [0] }),
    ]
    const due = dueReminders({ ...base, tasks, now: new Date('2026-12-10T08:21:00Z') })
    expect(due.map((d) => d.task.id)).toEqual(['early', 'late'])
  })

  it('ignores tasks with no reminder configured', () => {
    const t = task({ remindLeads: [] })
    expect(dueReminders({ ...base, tasks: [t], now: new Date('2026-12-10T08:10:30Z') })).toEqual([])
  })
})

describe('tasksForDay', () => {
  it('filters to the day and returns them in order', () => {
    const list = [
      task({ id: 'weekend-skip', repeat: 'weekdays', startDate: '2026-12-01', time: '10:00' }),
      task({ id: 'daily', repeat: 'daily', startDate: '2026-12-01', time: '08:00' }),
      task({ id: 'other-day', repeat: 'once', startDate: '2026-12-09', time: '07:00' }),
    ]
    expect(tasksForDay(list, '2026-12-10').map((t) => t.id)).toEqual(['daily', 'weekend-skip'])
    expect(tasksForDay(list, '2026-12-12').map((t) => t.id)).toEqual(['daily']) // Saturday
  })
})

describe('a task with reminders at 30 and 10 minutes', () => {
  const TZ_ = 'Europe/London'
  const base_ = {
    done: new Set<string>(),
    today: '2026-12-10' as const,
    timeZone: TZ_,
    windowMs: 15 * 60 * 1000,
  }
  // 09:15 London in December is 09:15 UTC.
  const t = task({ time: '09:15', remindLeads: [30, 10], startDate: '2026-12-10' })

  it('fires both, at the right two instants', () => {
    expect(reminderInstant(t, '2026-12-10', TZ_, 30)?.toISOString()).toBe('2026-12-10T08:45:00.000Z')
    expect(reminderInstant(t, '2026-12-10', TZ_, 10)?.toISOString()).toBe('2026-12-10T09:05:00.000Z')
  })

  it('delivers the 30-minute one without the 10-minute one', () => {
    const due = dueReminders({ ...base_, tasks: [t], now: new Date('2026-12-10T08:45:10Z') })
    expect(due.map((d) => d.lead)).toEqual([30])
  })

  it('delivers the 10-minute one later, and does not repeat the first', () => {
    const alreadyFired = new Set([reminderKey('t1', '2026-12-10', 30)])
    const due = dueReminders({
      ...base_,
      tasks: [t],
      now: new Date('2026-12-10T09:05:10Z'),
      alreadyFired,
    })
    expect(due.map((d) => d.lead)).toEqual([10])
  })

  it('drops the 30-minute one once it is older than the window', () => {
    // 08:45 is 20 minutes before 09:05, so with a 15-minute window only T-10 is still fresh.
    // A reminder this stale is noise, which is the whole reason the window is bounded.
    const due = dueReminders({ ...base_, tasks: [t], now: new Date('2026-12-10T09:05:10Z') })
    expect(due.map((d) => d.lead)).toEqual([10])
  })

  it('gives each lead its own identity, so one cannot suppress the other', () => {
    // A window wide enough to hold both, e.g. after the scheduler was down for half an hour.
    const due = dueReminders({
      ...base_,
      windowMs: 30 * 60 * 1000,
      tasks: [t],
      now: new Date('2026-12-10T09:05:10Z'),
    })
    expect(due.map((d) => d.lead)).toEqual([30, 10]) // ordered by when they fired
    expect(new Set(due.map((d) => d.key)).size).toBe(2)
  })

  it('stops both once the task is ticked off', () => {
    const done = new Set([completionKey('t1', '2026-12-10')])
    const due = dueReminders({ ...base_, done, tasks: [t], now: new Date('2026-12-10T09:05:10Z') })
    expect(due).toEqual([])
  })

  it('is the default for a new task', () => {
    expect(DEFAULT_REMIND_LEADS).toEqual([30, 10])
  })
})

describe('remindersLabel', () => {
  it('phrases the default pair the way a person would', () => {
    expect(remindersLabel([30, 10])).toBe('30 and 10 min before')
  })

  it('keeps a single lead in its existing wording', () => {
    expect(remindersLabel([10])).toBe('10 min before')
    expect(remindersLabel([60])).toBe('1 hour before')
    expect(remindersLabel([0])).toBe('At start time')
    expect(remindersLabel([])).toBe('Off')
  })

  it('handles three, and folds "at start time" in separately', () => {
    expect(remindersLabel([60, 30, 10])).toBe('1 hour, 30 and 10 min before')
    expect(remindersLabel([60, 30])).toBe('1 hour and 30 min before')
    expect(remindersLabel([30, 0])).toBe('30 min before, and at start time')
  })

  it('does not care what order it is given them in', () => {
    expect(remindersLabel([10, 30])).toBe(remindersLabel([30, 10]))
  })
})

describe('normaliseLeads', () => {
  it('keeps only known leads, longest first, without duplicates', () => {
    expect(normaliseLeads([10, 30, 10, 7, 'x', null, 60])).toEqual([60, 30, 10])
  })

  it('refuses prototype keys the way the enum guards do', () => {
    expect(normaliseLeads(['constructor', '__proto__'])).toEqual([])
  })

  it('caps the list', () => {
    expect(normaliseLeads([0, 5, 10, 15, 30, 60]).length).toBe(MAX_REMIND_LEADS)
  })

  it('is empty for anything that is not a list', () => {
    expect(normaliseLeads(null)).toEqual([])
    expect(normaliseLeads('30,10')).toEqual([])
  })
})
