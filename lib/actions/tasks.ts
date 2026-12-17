'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, getUser } from '@/lib/supabase/server'
import {
  CATEGORIES,
  MAX_REMIND_LEADS,
  REMINDER_LEADS,
  REPEATS,
  TITLE_MAX,
  DETAILS_MAX,
  sortLeads,
} from '@/lib/domain/task'
import { HM_RE, YMD_RE, isValidTimeZone, isYmd, todayIn } from '@/lib/domain/date'

export type TaskActionState = {
  error?: string
  fieldErrors?: Partial<Record<'title' | 'details' | 'time' | 'date' | 'endDate', string>>
  ok?: boolean
  id?: string
}

/**
 * Input validation.
 *
 * Every rule here is also a CHECK constraint or an enum in the database. That duplication is
 * deliberate: this layer exists to give the user a usable message, the database constraint exists
 * because this layer can be bypassed. v1 had neither — it coerced bad values to defaults and
 * wrote them back, so one malformed field silently rewrote the user's data.
 */
const taskSchema = z
  .object({
    title: z.string().trim().min(1, 'Give the task a title.').max(TITLE_MAX, `Keep the title under ${TITLE_MAX} characters.`),
    details: z.string().trim().max(DETAILS_MAX, `Keep details under ${DETAILS_MAX} characters.`).default(''),
    time: z
      .string()
      .trim()
      .regex(HM_RE, 'Enter a time as HH:MM.')
      .nullable()
      .or(z.literal('').transform(() => null)),
    date: z.string().trim().regex(YMD_RE, 'Pick a date.').refine(isYmd, 'That date does not exist.'),
    endDate: z
      .string()
      .trim()
      .regex(YMD_RE)
      .refine(isYmd, 'That date does not exist.')
      .nullable()
      .or(z.literal('').transform(() => null)),
    category: z.enum(CATEGORIES),
    repeat: z.enum(REPEATS),
    /*
     * A list of leads, matched against the allowed set — never coerced.
     *
     * Each checkbox posts its own `remind` value, so this arrives as an array of strings and an
     * unticked form sends none at all. Values are compared as text against the known set rather
     * than run through `z.coerce.number()`, which turns '' into 0 — and 0 is a legitimate lead
     * meaning "at start time", so coercion silently armed a reminder nobody asked for.
     */
    remind: z
      .array(z.string())
      .default([])
      .transform((vs) => vs.map((v) => v.trim()).filter((v) => v !== '' && v !== 'off'))
      .refine(
        (vs) => vs.every((v) => (REMINDER_LEADS as readonly number[]).includes(Number(v))),
        'Pick reminders from the list.',
      )
      .transform((vs) => sortLeads(vs.map(Number)))
      .refine((vs) => vs.length <= MAX_REMIND_LEADS, `At most ${MAX_REMIND_LEADS} reminders.`),
  })
  .refine((v) => v.remind.length === 0 || v.time !== null, {
    message: 'A reminder needs a start time.',
    path: ['time'],
  })
  .refine((v) => v.repeat === 'once' || v.endDate === null || v.endDate >= v.date, {
    message: 'The end date cannot be before the start date.',
    path: ['endDate'],
  })

function readForm(formData: FormData) {
  return taskSchema.safeParse({
    title: formData.get('title') ?? '',
    details: formData.get('details') ?? '',
    time: formData.get('time') ?? '',
    date: formData.get('date') ?? '',
    endDate: formData.get('endDate') ?? '',
    category: formData.get('category') ?? 'work',
    repeat: formData.get('repeat') ?? 'once',
    // getAll, not get: every ticked checkbox posts its own value under the same name.
    remind: formData.getAll('remind'),
  })
}

/**
 * Today, as it is for this user right now.
 *
 * Read from the profile rather than from the server's clock, because "is this date in the past"
 * has no answer without a zone: at 23:00 in Lagos it is already tomorrow in Auckland and still
 * today in London, and a server in UTC would refuse a perfectly valid date for one of them.
 *
 * A missing profile falls back to UTC, which is the same default the column carries.
 */
async function todayForUser(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<string> {
  const { data } = await supabase
    .from('profiles')
    .select('time_zone')
    .eq('id', userId)
    .maybeSingle()

  const zone = data?.time_zone
  return todayIn(isValidTimeZone(zone) ? zone : 'UTC')
}

function fieldErrorsFrom(err: z.ZodError): TaskActionState['fieldErrors'] {
  const out: Record<string, string> = {}
  for (const issue of err.issues) {
    const key = String(issue.path[0] ?? '')
    if (key && !out[key]) out[key] = issue.message
  }
  return out as TaskActionState['fieldErrors']
}

/* ------------------------------------------------------------------ */

export async function createTaskAction(
  _prev: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const parsed = readForm(formData)
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }
  const v = parsed.data

  const supabase = await createClient()

  /*
   * A task cannot be created in the past.
   *
   * Checked here so the message is readable, and again by a BEFORE INSERT trigger in migration
   * 0004 so it holds for anything that does not come through this action. The trigger is the
   * rule; this is the explanation.
   *
   * Only on create. An existing task stays editable even once its date has gone by — refusing
   * to let somebody correct a typo on yesterday's task would be a worse rule than the one being
   * enforced.
   */
  const today = await todayForUser(supabase, user.id)
  if (v.date < today) {
    return {
      fieldErrors: {
        date: 'That day has already passed. Pick today or a day after it.',
      },
    }
  }

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      // Supplied explicitly, and the RLS policy's WITH CHECK verifies it equals auth.uid().
      // The database is what enforces this, not this line.
      user_id: user.id,
      title: v.title,
      details: v.details,
      start_time: v.time,
      category: v.category,
      remind_leads: v.remind,
      repeat: v.repeat,
      start_date: v.date,
      end_date: v.repeat === 'once' ? null : v.endDate,
    })
    .select('id')
    .single()

  // A failed write is reported as a failure. v1's equivalent swallowed the error and told the
  // user "Saved." — the single most damaging pattern the audit found.
  if (error) return { error: describe(error.message, 'Could not save that task.') }

  revalidatePath('/')
  return { ok: true, id: data.id }
}

export async function updateTaskAction(
  _prev: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const id = formData.get('id')
  if (typeof id !== 'string' || !id) return { error: 'That task no longer exists.' }

  const parsed = readForm(formData)
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) }
  const v = parsed.data

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tasks')
    .update({
      title: v.title,
      details: v.details,
      start_time: v.time,
      category: v.category,
      remind_leads: v.remind,
      repeat: v.repeat,
      start_date: v.date,
      end_date: v.repeat === 'once' ? null : v.endDate,
    })
    .eq('id', id)
    // Belt and braces. RLS already restricts this to the owner's rows; the filter makes the
    // intent legible and means a policy mistake is not the only thing standing in the way.
    .eq('user_id', user.id)
    .select('id')

  if (error) return { error: describe(error.message, 'Could not save that change.') }
  // Zero rows means the row is gone or was never theirs. Either way, saying "saved" would lie.
  if (!data || data.length === 0) return { error: 'That task no longer exists.' }

  revalidatePath('/')
  return { ok: true, id }
}

export async function deleteTaskAction(formData: FormData): Promise<TaskActionState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const id = formData.get('id')
  if (typeof id !== 'string' || !id) return { error: 'That task no longer exists.' }

  const supabase = await createClient()
  /*
   * .select() so the number of rows removed is observable.
   *
   * Without it the call returns no data and `error` is null whether one row was deleted or none
   * were, and the action reported "Task deleted." either way. That is the exact defect the v1
   * audit rated highest — a UI confirming a write that never happened — reintroduced one layer
   * down. Row-level security means a delete aimed at someone else's task matches nothing, which
   * is precisely the case that must not report success.
   */
  const { data, error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id')

  if (error) return { error: describe(error.message, 'Could not delete that task.') }
  if (!data || data.length === 0) return { error: 'That task no longer exists.' }

  revalidatePath('/')
  return { ok: true }
}

/**
 * Tick a task off, or un-tick it, for one specific day.
 *
 * The day is part of the identity: a repeating task is completed independently on each day it
 * occurs. v1 stored a capped array on the task itself and silently dropped history past sixty
 * entries.
 */
export async function toggleCompletionAction(formData: FormData): Promise<TaskActionState> {
  const user = await getUser()
  if (!user) return { error: 'Your session has expired. Sign in again.' }

  const id = formData.get('taskId')
  const day = formData.get('day')
  const done = formData.get('done') === 'true'

  if (typeof id !== 'string' || !id) return { error: 'That task no longer exists.' }
  if (typeof day !== 'string' || !isYmd(day)) return { error: 'That day is not valid.' }

  const supabase = await createClient()

  if (done) {
    /*
     * A plain INSERT, not an upsert.
     *
     * PostgREST compiles `.upsert()` to `INSERT ... ON CONFLICT DO UPDATE`, and Postgres requires
     * the UPDATE privilege to *plan* that statement — whether or not a conflict actually occurs.
     * task_completions grants only select, insert and delete, and has no UPDATE policy, so every
     * attempt to tick a task off failed with a permission error. The whole point of the table is
     * that a row's existence is the fact being recorded; there is nothing to update.
     *
     * Idempotence comes from treating the unique violation as success: 23505 here means the row
     * is already there, which is precisely the state the caller asked for.
     */
    const { error } = await supabase
      .from('task_completions')
      .insert({ task_id: id, user_id: user.id, done_on: day })
    if (error && error.code !== '23505') {
      return { error: describe(error.message, 'Could not update that task.') }
    }
  } else {
    const { error } = await supabase
      .from('task_completions')
      .delete()
      .eq('task_id', id)
      .eq('done_on', day)
      .eq('user_id', user.id)
    if (error) return { error: describe(error.message, 'Could not update that task.') }
  }

  revalidatePath('/')
  return { ok: true }
}

/**
 * Store the browser's timezone so the server and the scheduler agree what day it is.
 *
 * This one write decides when every reminder fires, so a silent failure here means reminders at
 * the wrong hour with nothing to show for it. The result is checked and logged rather than
 * discarded. It is still not surfaced to the user: this runs automatically on load, and there is
 * nothing they could do about it — but a server-side log is the difference between a diagnosable
 * problem and an inexplicable one.
 */
export async function setTimeZoneAction(timeZone: string): Promise<void> {
  const user = await getUser()
  if (!user) return

  if (!isValidTimeZone(timeZone)) return // Not a zone this runtime knows. Leave the stored value alone.

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('profiles')
    .update({ time_zone: timeZone })
    .eq('id', user.id)
    .select('id')

  if (error) {
    console.error('[setTimeZone] could not store time zone:', error.message)
    return
  }
  if (!data || data.length === 0) {
    // No profile row. The signup trigger should have made one; if it did not, every reminder for
    // this account is computed against the default zone and nothing else will say so.
    console.error('[setTimeZone] no profile row for user', user.id)
    return
  }
  revalidatePath('/')
}

/**
 * Turn a Postgres error into something a person can act on, without leaking schema detail.
 * Constraint names are matched because they encode a rule the user actually broke.
 */
function describe(message: string, fallback: string): string {
  if (/tasks_reminder_needs_time/.test(message)) return 'A reminder needs a start time.'
  if (/tasks_end_after_start/.test(message)) return 'The end date cannot be before the start date.'
  if (/tasks_once_has_no_end/.test(message)) return 'A one-off task cannot have an end date.'
  if (/title_check|char_length/.test(message)) return 'That title or detail text is too long.'
  if (/row-level security/i.test(message)) return 'You do not have access to that task.'
  if (/JWT|expired/i.test(message)) return 'Your session has expired. Sign in again.'
  return fallback
}
