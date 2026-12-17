/**
 * Account settings.
 *
 * Pure values and guards, no I/O — same shape as the rest of lib/domain, so the settings page,
 * the server action and the database constraint all agree on the allowed set without importing
 * each other.
 */

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

export const THEME_LABELS: Record<Theme, string> = {
  system: 'Match my device',
  light: 'Light',
  dark: 'Dark',
}

const THEME_SET: ReadonlySet<string> = new Set(THEMES)
export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && THEME_SET.has(v)

/**
 * Where the theme is kept in the browser.
 *
 * The profile row is the source of truth across devices, but it arrives with the page, and the
 * page needs a theme before its first paint. localStorage is read by a small blocking script in
 * the document head so the correct scheme is on <html> before anything renders — without it the
 * app paints light, then flips to dark a few hundred milliseconds later, on every single load.
 */
export const THEME_STORAGE_KEY = 'daily-tasks.theme'

/* ------------------------------------------------------------------ */
/* Reminder sound                                                      */
/* ------------------------------------------------------------------ */

/**
 * The tone played when a reminder fires **while the app is open**.
 *
 * This deliberately does not claim to set the notification sound, because on the web that is
 * not a thing an app can do. A push notification is drawn by the operating system, and the
 * `sound` property that once existed in the Notification spec was dropped and implemented by
 * nobody — Chrome, Firefox and Safari all play the system notification sound and offer no hook
 * to change it. An app that presented a tone picker and silently failed to apply it to push
 * would be lying to the user, so the setting is labelled for what it actually controls.
 *
 * The tones are synthesised with the Web Audio API rather than shipped as files: three audio
 * assets to download, cache and version is a poor trade for three notes.
 */
export const REMINDER_SOUNDS = ['none', 'chime', 'ping', 'marimba'] as const
export type ReminderSound = (typeof REMINDER_SOUNDS)[number]

export const REMINDER_SOUND_LABELS: Record<ReminderSound, string> = {
  none: 'Silent',
  chime: 'Chime',
  ping: 'Ping',
  marimba: 'Marimba',
}

/*
 * What each one sounds like, in words.
 *
 * Four names in a row say nothing about which to pick -- "Ping" and "Chime" are the same promise
 * -- and auditioning all of them to find out is a worse way to spend the time than reading one
 * line each.
 */
export const REMINDER_SOUND_HINTS: Record<ReminderSound, string> = {
  none: 'No sound, just the notification',
  chime: 'Two notes, rising',
  ping: 'One short, bright note',
  marimba: 'A soft three-note chord',
}

const SOUND_SET: ReadonlySet<string> = new Set(REMINDER_SOUNDS)
export const isReminderSound = (v: unknown): v is ReminderSound =>
  typeof v === 'string' && SOUND_SET.has(v)

/**
 * Each tone as a short list of partials: frequency in hertz, when it starts, how long it rings.
 * Read by the Web Audio player in lib/sound.ts.
 */
export const SOUND_RECIPES: Record<Exclude<ReminderSound, 'none'>, Array<[number, number, number]>> = {
  // A rising perfect fifth. Reads as "attention", not "something broke".
  chime: [
    [880, 0, 0.5],
    [1318.5, 0.11, 0.55],
  ],
  // One short, bright note.
  ping: [[1568, 0, 0.3]],
  // A major triad, struck in sequence with a soft decay.
  marimba: [
    [523.25, 0, 0.42],
    [659.25, 0.08, 0.42],
    [783.99, 0.16, 0.5],
  ],
}

/* ------------------------------------------------------------------ */
/* The settings a profile carries                                      */
/* ------------------------------------------------------------------ */

export type Settings = {
  displayName: string | null
  theme: Theme
  reminderSound: ReminderSound
  timeZone: string
  locale: string | null
}

export const DEFAULT_SETTINGS: Settings = {
  displayName: null,
  theme: 'system',
  reminderSound: 'chime',
  timeZone: 'UTC',
  locale: null,
}

/** Reads a profile row defensively — a missing or malformed column falls back, never throws. */
export function settingsFromRow(row: unknown): Settings {
  if (typeof row !== 'object' || row === null) return DEFAULT_SETTINGS
  const r = row as Record<string, unknown>

  return {
    displayName: typeof r.display_name === 'string' && r.display_name.trim() !== '' ? r.display_name : null,
    theme: isTheme(r.theme) ? r.theme : DEFAULT_SETTINGS.theme,
    reminderSound: isReminderSound(r.reminder_sound)
      ? r.reminder_sound
      : DEFAULT_SETTINGS.reminderSound,
    timeZone: typeof r.time_zone === 'string' && r.time_zone !== '' ? r.time_zone : DEFAULT_SETTINGS.timeZone,
    locale: typeof r.locale === 'string' && r.locale !== '' ? r.locale : null,
  }
}

export const DISPLAY_NAME_MAX = 120
