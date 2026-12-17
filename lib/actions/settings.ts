'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, getUser } from '@/lib/supabase/server'
import { isValidTimeZone } from '@/lib/domain/date'
import { DISPLAY_NAME_MAX, REMINDER_SOUNDS, THEMES } from '@/lib/domain/settings'

export type SettingsState = {
  error?: string
  notice?: string
  fieldErrors?: Partial<Record<'displayName' | 'theme' | 'reminderSound' | 'timeZone', string>>
  ok?: boolean
}

/**
 * Every value is matched against a known set rather than written through.
 *
 * These land in a row the user controls and are read back into the page — theme becomes an
 * attribute on <html>, reminderSound selects a code path. The database has CHECK constraints
 * saying the same thing; this exists so a rejection is a sentence rather than a 400.
 */
const settingsSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(DISPLAY_NAME_MAX, `Keep your name under ${DISPLAY_NAME_MAX} characters.`)
    .transform((v) => (v === '' ? null : v)),
  theme: z.enum(THEMES),
  reminderSound: z.enum(REMINDER_SOUNDS),
})

/**
 * Turns a failed write into a sentence someone can act on.
 *
 * The case worth naming is a database that has not had migration 0004 applied: theme and
 * reminder_sound do not exist there, so every save fails and a generic "try again" only invites
 * the user to fail again. PostgREST reports that two different ways depending on where it
 * notices -- PGRST204 from its own schema cache when the column is missing from the request
 * body, and Postgres 42703 when the statement reaches the server -- and the wording of each
 * differs between versions, so both codes and both phrasings are matched.
 */
function describeWriteFailure(error: { message?: string; code?: string }, what: string): string {
  const code = error.code ?? ''
  const message = error.message ?? ''
  const schemaOutOfDate =
    code === 'PGRST204' || code === '42703' || /does not exist|schema cache/i.test(message)

  if (schemaOutOfDate) {
    return (
      `This database is missing migration 0004, so your ${what} cannot be saved yet. ` +
      'Run supabase/migrations/0004_settings_and_history.sql against it, then try again.'
    )
  }
  return `Could not save your ${what}. Try again.`
}

export async function updateSettingsAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const parsed = settingsSchema.safeParse({
    displayName: formData.get('displayName') ?? '',
    theme: formData.get('theme') ?? 'system',
    reminderSound: formData.get('reminderSound') ?? 'chime',
  })

  if (!parsed.success) {
    const out: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '')
      if (key && !out[key]) out[key] = issue.message
    }
    return { fieldErrors: out as SettingsState['fieldErrors'] }
  }

  const v = parsed.data
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('profiles')
    .update({
      display_name: v.displayName,
      theme: v.theme,
      reminder_sound: v.reminderSound,
    })
    .eq('id', user.id)
    .select('id')

  if (error) {
    return { error: describeWriteFailure(error, 'settings') }
  }

  /*
   * An update that matches no rows is not an error in Postgres, so a missing profile row would
   * otherwise report success and change nothing — the same class of silent failure the audit
   * found throughout v1.
   */
  if (!data || data.length === 0) {
    return { error: 'Your profile could not be found. Sign out and in again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/', 'layout')
  return { ok: true, notice: 'Settings saved.' }
}

/**
 * Time zone, written separately.
 *
 * The browser detects this and syncs it silently on load; the settings page also lets it be set
 * by hand for someone who travels and does not want their day boundaries moving with them.
 */
export async function updateTimeZoneAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const timeZone = formData.get('timeZone')
  if (!isValidTimeZone(timeZone)) {
    return { fieldErrors: { timeZone: 'That is not a time zone this browser recognises.' } }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('profiles')
    .update({ time_zone: timeZone })
    .eq('id', user.id)
    .select('id')

  if (error) return { error: describeWriteFailure(error, 'time zone') }
  if (!data || data.length === 0) {
    return { error: 'Your profile could not be found. Sign out and in again.' }
  }

  revalidatePath('/', 'layout')
  return { ok: true, notice: 'Time zone saved.' }
}
