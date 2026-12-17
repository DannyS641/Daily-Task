import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
// web-push v4 is pure ESM with named exports only — there is no default export to import.
import { sendNotification, setVapidDetails } from 'web-push'
import { createAdminClient } from '@/lib/supabase/server'
import { serverEnv, clientEnv } from '@/lib/env'
import { addDays, isValidTimeZone, todayIn, formatTimeOfDay, type Ymd } from '@/lib/domain/date'
import {
  completionSetFrom,
  dueReminders,
  reminderKey,
  reminderLabel,
  taskFromRow,
  type DueReminder,
  type Task,
} from '@/lib/domain/task'

/**
 * The reminder scheduler.
 *
 * Runs on a timer, finds every reminder whose moment has arrived, and pushes it once.
 *
 * Three properties this is built around:
 *
 *  1. **Exactly once.** The delivery record is written *before* the push is sent, and its primary
 *     key is (task_id, occurs_on, lead_minutes) — a task with reminders at T-30 and T-10 has
 *     two distinct occurrences on the same day. Two overlapping runs cannot both claim one,
 *     because the second insert loses to the primary key. v1's in-browser equivalent keyed on
 *     id|time|remind, so editing a task re-fired a reminder the user had already dismissed.
 *
 *  2. **Correct "now" per user.** The server runs in UTC; whether someone's 09:15 has arrived
 *     depends on their zone, which lives on their profile. All the date arithmetic is the same
 *     pure code the UI uses, so the two cannot drift.
 *
 *  3. **No unbounded work.** Only users with a registered device are considered, and only tasks
 *     that can produce a reminder at all are fetched (there is a partial index for exactly this).
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * How far back to look.
 *
 * Must be at least as long as the gap between runs, or a reminder that came due between two runs
 * is never seen. Generous on purpose: a missed reminder is the failure this exists to prevent,
 * and a late one is still useful. Anything older than this is dropped rather than delivered,
 * because a notification for something that was due two hours ago is noise.
 */
const WINDOW_MS = 15 * 60 * 1000

/** Give up on an endpoint after this many consecutive failures. */
const MAX_FAILURES = 5

/** Cap per run so one pathological account cannot stall the whole schedule. */
const MAX_USERS_PER_RUN = 500

/**
 * Is this a locale tag Intl will accept?
 *
 * Asked by construction rather than by pattern, because the set Intl accepts is defined by the
 * runtime's ICU data, not by a regex anyone can write correctly.
 */
function isUsableLocale(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false
  try {
    new Intl.DateTimeFormat(value, { hour: 'numeric' })
    return true
  } catch {
    return false
  }
}

/** Constant-time comparison, so the secret cannot be recovered a byte at a time. */
function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) {
    // Still do a comparison so the failure takes the same shape; the result is discarded.
    timingSafeEqual(a, a)
    return false
  }
  return timingSafeEqual(a, b)
}

function authorise(request: Request): boolean {
  /*
   * Reads the variable directly rather than through serverEnv().
   *
   * serverEnv() validates the whole server environment and throws when anything required is
   * absent — including SUPABASE_SERVICE_ROLE_KEY, which has nothing to do with whether this
   * caller is who they say they are. Going through it would turn "deployment half-configured"
   * into an unhandled 500 on an endpoint whose first job is to answer 401.
   *
   * A short or absent secret fails closed. The length floor matches the one serverEnv() applies,
   * so a token too weak to be worth comparing is rejected rather than compared.
   */
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false

  const header = request.headers.get('authorization') ?? ''
  if (!header.startsWith('Bearer ')) return false
  return secretMatches(header.slice('Bearer '.length), secret)
}

interface Outcome {
  users: number
  /** Accounts whose processing threw. Non-zero means somebody silently got no reminders. */
  userErrors: number
  due: number
  claimed: number
  sent: number
  dropped: number
  prunedEndpoints: number
}

export async function POST(request: Request) {
  return run(request)
}

// Vercel Cron issues GET. Same handler, same authorisation.
export async function GET(request: Request) {
  return run(request)
}

async function run(request: Request): Promise<Response> {
  /*
   * Authorisation first, configuration second — the order matters.
   *
   * It used to answer "Scheduler is not configured" (503) before checking the bearer token, so
   * an anonymous caller could tell a deployment with no CRON_SECRET or no VAPID keys from a
   * fully configured one, just by hitting the URL. Nothing about this endpoint's internal state
   * is owed to an unauthenticated caller.
   *
   * A missing CRON_SECRET makes authorise() return false, so an unconfigured deployment answers
   * 401 like any other failed attempt. That is the honest answer: it genuinely cannot
   * authenticate the request.
   */
  if (!authorise(request)) {
    return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 })
  }

  let env
  try {
    env = serverEnv()
  } catch {
    return NextResponse.json({ error: 'Scheduler is not configured.' }, { status: 503 })
  }

  const publicKey = clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!publicKey || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    return NextResponse.json(
      { error: 'Push keys are not set. Run `npm run keys:vapid`.' },
      { status: 503 },
    )
  }
  setVapidDetails(env.VAPID_SUBJECT, publicKey, env.VAPID_PRIVATE_KEY)

  const db = createAdminClient()
  const now = new Date()
  const out: Outcome = { users: 0, userErrors: 0, due: 0, claimed: 0, sent: 0, dropped: 0, prunedEndpoints: 0 }

  /*
   * Only users with at least one live endpoint can receive anything, so they bound the work.
   *
   * Ordered by last_used_at ascending, nulls first. Without an ORDER BY the row order is whatever
   * Postgres happens to return, which is stable enough in practice that the same users won
   * every run — so with more than MAX_USERS_PER_RUN users, the ones past the cap would never be
   * served at all. "Deferred to the next run" is only true if the next run starts somewhere else.
   * Least-recently-delivered first makes the cap a rotation instead of a cliff.
   */
  const { data: subRows, error: subErr } = await db
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth, failure_count, last_used_at')
    .lt('failure_count', MAX_FAILURES)
    .order('last_used_at', { ascending: true, nullsFirst: true })
    .order('id', { ascending: true })

  if (subErr) {
    return NextResponse.json({ error: 'Could not read subscriptions.' }, { status: 500 })
  }

  const byUser = new Map<string, typeof subRows>()
  for (const row of subRows ?? []) {
    const list = byUser.get(row.user_id)
    if (list) list.push(row)
    else byUser.set(row.user_id, [row])
  }

  const userIds = [...byUser.keys()].slice(0, MAX_USERS_PER_RUN)
  if (userIds.length < byUser.size) {
    console.warn(
      `[reminders] ${byUser.size - userIds.length} users deferred to the next run (cap ${MAX_USERS_PER_RUN}).`,
    )
  }

  const { data: profiles } = await db
    .from('profiles')
    .select('id, time_zone, locale')
    .in('id', userIds)

  const zoneOf = new Map<string, string>()
  const localeOf = new Map<string, string | undefined>()
  for (const p of profiles ?? []) {
    zoneOf.set(p.id, isValidTimeZone(p.time_zone) ? p.time_zone : 'UTC')
    /*
     * The locale is validated here, not trusted.
     *
     * profiles.locale is only length-constrained in the schema, and the RLS update policy lets
     * any account set it to any string. It then reached a bare Intl constructor inside this
     * loop, where a RangeError is not caught — so one account writing 'en_US' to its own profile
     * stopped reminders for every account processed after it, on every run, permanently. A
     * cross-tenant denial of service costing one PostgREST call.
     */
    localeOf.set(p.id, isUsableLocale(p.locale) ? p.locale : undefined)
  }

  for (const userId of userIds) {
    /*
     * Each user is processed in isolation. Anything unexpected — a malformed row, an Intl edge,
     * a transient client error — costs that one person this run and nobody else. Before this,
     * every user after the failing one silently got nothing, which is the precise failure mode
     * the v1 audit spent four findings on.
     */
    try {
      await processUser(userId)
    } catch (err) {
      out.userErrors += 1
      console.error('[reminders] user failed, continuing:', userId, (err as Error)?.message)
    }
  }

  return NextResponse.json({ ok: true, ...out, at: now.toISOString() })

  async function processUser(userId: string) {
    const timeZone = zoneOf.get(userId) ?? 'UTC'
    const locale = localeOf.get(userId) ?? undefined
    const today = todayIn(timeZone, now)
    // dueReminders inspects yesterday, today and tomorrow, so the lookups must cover all three.
    const days: Ymd[] = [addDays(today, -1), today, addDays(today, 1)]

    const { data: taskRows } = await db
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      /*
       * `not(column, 'eq', '{}')` rather than `neq('remind_leads', '{}')`.
       *
       * Both send the same thing — postgrest-js interpolates the value straight into
       * `remind_leads=neq.{}`, and `{}` is how Postgres spells the empty array in a filter. But
       * the generated type for `neq` mirrors the column type, `number[]`, which a literal cannot
       * satisfy, and passing an actual `[]` would serialise to `neq.` and silently match
       * nothing. The `not` overload accepts `unknown`, so this is correct without a cast that
       * would hide the mismatch.
       *
       * Matches the partial index: `where remind_leads <> '{}'`.
       */
      .not('remind_leads', 'eq', '{}')
      .lte('start_date', days[2])
      .or(`end_date.is.null,end_date.gte.${days[0]}`)

    const tasks: Task[] = (taskRows ?? [])
      .map(taskFromRow)
      .filter((t): t is Task => t !== null)

    if (tasks.length === 0) return
    out.users += 1

    const [{ data: completionRows }, { data: deliveredRows }] = await Promise.all([
      db.from('task_completions').select('task_id, done_on').eq('user_id', userId).in('done_on', days),
      db
        .from('reminder_deliveries')
        .select('task_id, occurs_on, lead_minutes')
        .eq('user_id', userId)
        .in('occurs_on', days),
    ])

    const done = completionSetFrom(completionRows ?? [])
    // reminderKey is `${taskId}@${day}#${lead}`; build the same shape from the delivery rows.
    const alreadyFired = new Set(
      (deliveredRows ?? []).map((r) => reminderKey(r.task_id, r.occurs_on as Ymd, r.lead_minutes)),
    )

    const due = dueReminders({
      tasks,
      done,
      today,
      now,
      timeZone,
      windowMs: WINDOW_MS,
      alreadyFired,
    })
    out.due += due.length

    for (const reminder of due) {
      const claimed = await claim(db, userId, reminder)
      if (!claimed) {
        // Another run got there first. Not an error — this is the mechanism working.
        out.dropped += 1
        continue
      }
      out.claimed += 1

      const payload = JSON.stringify({
        title: reminder.task.title,
        body: bodyFor(reminder, locale),
        url: `/?d=${reminder.day}`,
        // Distinct tag per lead, so the T-10 push does not silently replace the T-30 one.
        tag: reminder.key,
        at: reminder.firesAt.getTime(),
      })

      const subs = byUser.get(userId) ?? []
      const result = await deliver(db, subs, payload)
      out.sent += result.sent
      out.prunedEndpoints += result.pruned

      /*
       * Drop pruned endpoints from the in-memory list too.
       *
       * deliver() deletes dead rows from the database, but the list here was built once at the
       * top of the run. Without this, every later reminder in the same run is claimed, sent to
       * an endpoint already known to be gone, counted as a permanent failure, and therefore
       * never retried — a claimed-but-undelivered reminder, which is exactly the state the
       * claim-before-send design exists to make impossible.
       */
      if (result.prunedIds.length) {
        byUser.set(
          userId,
          subs.filter((sub) => !result.prunedIds.includes(sub.id)),
        )
      }

      if (result.sent === 0 && result.retriable) {
        /*
         * Every endpoint failed for a reason that might clear up (timeout, 500 from the push
         * service). Release the claim so the next run tries again. Deliberately not done for
         * permanent failures — re-attempting a 410 forever would be a loop with no exit.
         */
        await db
          .from('reminder_deliveries')
          .delete()
          .eq('task_id', reminder.task.id)
          .eq('occurs_on', reminder.day)
          .eq('lead_minutes', reminder.lead)
        out.claimed -= 1
      }
    }
  }
}

/**
 * Human text for the notification body.
 *
 * Phrased from the lead that actually fired, not from the task's whole set — the T-30 push should
 * say "30 min before", not "30 and 10 min before". They are separate notifications about the same
 * task, and each has to make sense on a lock screen on its own.
 */
function bodyFor(reminder: DueReminder, locale?: string): string {
  const when = formatTimeOfDay(reminder.task.time, locale)
  if (reminder.lead === 0) return `Starting now — ${when}`
  return `${when} · ${reminderLabel(reminder.lead)}`
}

/**
 * Write the delivery record. Returns false if it already existed.
 *
 * This is the whole idempotency mechanism: the primary key (task_id, occurs_on, lead_minutes)
 * is what makes a
 * second concurrent run lose. `ignoreDuplicates` turns the conflict into an empty result rather
 * than an error, so "already sent" and "failed" stay distinguishable.
 */
async function claim(
  db: ReturnType<typeof createAdminClient>,
  userId: string,
  reminder: DueReminder,
): Promise<boolean> {
  const { data, error } = await db
    .from('reminder_deliveries')
    .upsert(
      {
        task_id: reminder.task.id,
        user_id: userId,
        occurs_on: reminder.day,
        lead_minutes: reminder.lead,
        channel: 'push',
      },
      { onConflict: 'task_id,occurs_on,lead_minutes', ignoreDuplicates: true },
    )
    .select('task_id')

  if (error) {
    console.error('[reminders] could not claim', reminder.key, error.message)
    return false
  }
  return (data ?? []).length > 0
}

interface DeliveryResult {
  sent: number
  pruned: number
  /** Ids of rows deleted during this call, so the caller can forget them too. */
  prunedIds: string[]
  /**
   * True when at least one endpoint failed for a reason that might clear up.
   *
   * Previously this was "every failure was temporary", so a single dead endpoint alongside a
   * transiently-failing one marked the whole occurrence permanent and dropped it for both. A
   * dead endpoint is removed from the table by this same call, so it cannot cause a retry loop —
   * which means the cautious reading was costing deliveries for no benefit.
   */
  retriable: boolean
}

async function deliver(
  db: ReturnType<typeof createAdminClient>,
  subs: ReadonlyArray<{ id: string; endpoint: string; p256dh: string; auth: string; failure_count: number }>,
  payload: string,
): Promise<DeliveryResult> {
  let sent = 0
  const prunedIds: string[] = []
  let anyTransient = false

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          // TTL matches the lookback window: if the push service cannot deliver within fifteen
          // minutes the reminder is stale, and a stale reminder is noise rather than a reminder.
          { TTL: WINDOW_MS / 1000 },
        )
        sent += 1
        await db
          .from('push_subscriptions')
          .update({ last_used_at: new Date().toISOString(), failure_count: 0 })
          .eq('id', sub.id)
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode

        // 404/410: the browser is gone for good. Delete rather than retry forever.
        if (status === 404 || status === 410) {
          await db.from('push_subscriptions').delete().eq('id', sub.id)
          prunedIds.push(sub.id)
          return
        }

        // 400/401/403/413: the request itself is wrong (bad keys, payload too large). Retrying
        // changes nothing for this endpoint. Anything else — a timeout, a 5xx from the push
        // service, a network error with no status at all — might succeed next run.
        const permanent = typeof status === 'number' && status >= 400 && status < 500
        if (!permanent) anyTransient = true

        const next = sub.failure_count + 1
        if (next >= MAX_FAILURES) {
          await db.from('push_subscriptions').delete().eq('id', sub.id)
          prunedIds.push(sub.id)
        } else {
          await db.from('push_subscriptions').update({ failure_count: next }).eq('id', sub.id)
        }
        console.error('[reminders] push failed', status ?? 'no status')
      }
    }),
  )

  return { sent, pruned: prunedIds.length, prunedIds, retriable: sent === 0 && anyTransient }
}
