import { describe, it, expect } from 'vitest'
import {
  DEFAULT_SETTINGS,
  REMINDER_SOUNDS,
  SOUND_RECIPES,
  THEMES,
  isReminderSound,
  isTheme,
  settingsFromRow,
} from '../lib/domain/settings'

describe('vocabulary guards', () => {
  it('accepts every value the database constraint allows', () => {
    for (const t of THEMES) expect(isTheme(t)).toBe(true)
    for (const s of REMINDER_SOUNDS) expect(isReminderSound(s)).toBe(true)
  })

  it('rejects prototype keys rather than walking the prototype chain', () => {
    // The same class of bug as the v1 category lookup: `KNOWN[value] ? value : fallback`
    // returns Object's constructor for "constructor" and passes the truthiness check.
    for (const key of ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      expect(isTheme(key)).toBe(false)
      expect(isReminderSound(key)).toBe(false)
    }
  })

  it('rejects non-strings', () => {
    for (const v of [null, undefined, 42, {}, [], true]) {
      expect(isTheme(v)).toBe(false)
      expect(isReminderSound(v)).toBe(false)
    }
  })
})

describe('settingsFromRow', () => {
  it('falls back wholesale when there is no row', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_SETTINGS)
    expect(settingsFromRow(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(settingsFromRow('a string')).toEqual(DEFAULT_SETTINGS)
  })

  it('reads a row written before migration 0004 added the columns', () => {
    // The columns are simply absent. This must not throw, and must not leave the account
    // without a theme -- it is what every existing profile looks like until the migration runs.
    const s = settingsFromRow({ display_name: 'Ada', time_zone: 'Africa/Lagos', locale: 'en-NG' })
    expect(s.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(s.reminderSound).toBe(DEFAULT_SETTINGS.reminderSound)
    expect(s.displayName).toBe('Ada')
    expect(s.timeZone).toBe('Africa/Lagos')
  })

  it('substitutes defaults for values outside the vocabulary', () => {
    const s = settingsFromRow({ theme: 'neon', reminder_sound: 'airhorn' })
    expect(s.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(s.reminderSound).toBe(DEFAULT_SETTINGS.reminderSound)
  })

  it('treats a blank display name as no display name', () => {
    expect(settingsFromRow({ display_name: '   ' }).displayName).toBeNull()
    expect(settingsFromRow({ display_name: '' }).displayName).toBeNull()
  })

  it('treats a blank locale as none, so Intl uses the browser default', () => {
    expect(settingsFromRow({ locale: '' }).locale).toBeNull()
  })

  it('keeps every value it is given when the row is well formed', () => {
    expect(
      settingsFromRow({
        display_name: 'Ada',
        theme: 'dark',
        reminder_sound: 'marimba',
        time_zone: 'Europe/Berlin',
        locale: 'de-DE',
      }),
    ).toEqual({
      displayName: 'Ada',
      theme: 'dark',
      reminderSound: 'marimba',
      timeZone: 'Europe/Berlin',
      locale: 'de-DE',
    })
  })
})

describe('sound recipes', () => {
  it('has a playable recipe for every sound except silence', () => {
    for (const s of REMINDER_SOUNDS) {
      if (s === 'none') continue
      expect(SOUND_RECIPES[s], `no recipe for ${s}`).toBeTruthy()
      expect(SOUND_RECIPES[s].length).toBeGreaterThan(0)
    }
  })

  it('uses audible frequencies and finite durations', () => {
    for (const s of REMINDER_SOUNDS) {
      if (s === 'none') continue
      for (const [freq, at, length] of SOUND_RECIPES[s]) {
        expect(freq).toBeGreaterThan(80)
        expect(freq).toBeLessThan(12_000)
        expect(length).toBeGreaterThan(0)
        expect(at).toBeGreaterThanOrEqual(0)
      }
    }
  })
})
