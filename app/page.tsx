import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient, getUser } from '@/lib/supabase/server'
import { clientEnv } from '@/lib/env'
import {
  addDays,
  describeRelativeDay,
  formatDayLong,
  formatWeekday,
  isValidTimeZone,
  isYmd,
  todayIn,
} from '@/lib/domain/date'
import {
  completionSetFrom,
  progressFor,
  taskFromRow,
  tasksForDay,
  type Task,
} from '@/lib/domain/task'
import { settingsFromRow } from '@/lib/domain/settings'
import { BrandMark, ChevronLeftIcon, ChevronRightIcon } from '@/components/icons'
import { AccountMenu } from '@/components/day/account-menu'
import { DayView } from '@/components/day/day-view'
import { NextUp } from '@/components/day/next-up'
import { ReminderToggle } from '@/components/day/reminder-toggle'
import { TimeZoneSync } from '@/components/day/timezone-sync'

export const dynamic = 'force-dynamic'

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string }>
}) {
  const user = await getUser()
  if (!user) redirect('/sign-in')

  const supabase = await createClient()

  const { data: profile } = await supabase
    .from('profiles')
    /*
     * '*' rather than a column list, deliberately.
     *
     * PostgREST fails the whole select if one named column does not exist, so listing
     * theme/reminder_sound would make this query — and with it the time zone, which decides what
     * 'today' means — fail outright on any database where migration 0004 has not been applied
     * yet. Asking for the row and reading defensively degrades to defaults instead of breaking.
     * The row is the caller's own and RLS-scoped, so there is nothing extra to withhold.
     */
    .select('*')
    .eq('id', user.id)
    .maybeSingle()

  const settings = settingsFromRow(profile)
  const timeZone = isValidTimeZone(profile?.time_zone) ? profile.time_zone : 'UTC'
  const today = todayIn(timeZone)

  // The viewed day comes from the URL, so the day view is linkable, bookmarkable and works with
  // the back button. An unparseable value falls back to today rather than throwing.
  const sp = await searchParams
  const day = isYmd(sp.d) ? sp.d : today

  /*
   * Only the rows that can possibly appear on this day. v1 loaded the entire corpus into the
   * browser and filtered it on every render, which the audit flagged as O(tasks x completions)
   * work repeated on a 15-second timer.
   */
  const { data: taskRows, error: tasksError } = await supabase
    .from('tasks')
    .select('*')
    .lte('start_date', day)
    .or(`end_date.is.null,end_date.gte.${day}`)

  const { data: completionRows } = await supabase
    .from('task_completions')
    .select('task_id, done_on')
    .eq('done_on', day)

  // A row the model refuses is dropped from the view and counted, rather than silently coerced
  // into something that looks fine.
  const parsed: Task[] = []
  let rejected = 0
  for (const row of taskRows ?? []) {
    const t = taskFromRow(row)
    if (t) parsed.push(t)
    else rejected++
  }

  const dayTasks = tasksForDay(parsed, day)
  const done = completionSetFrom(completionRows ?? [])
  const progress = progressFor(dayTasks, day, done)

  const relative = describeRelativeDay(day, today, profile?.locale ?? undefined)
  const isToday = day === today

  return (
    <>
      <TimeZoneSync stored={profile?.time_zone ?? null} />

      <header className="band top">
        <div className="wrap">
          <div className="bar1">
            <span className="brand">
              <BrandMark />
              Daily tasks
            </span>
            <div className="bar-r">
              {/* Rendered only when the deployment actually has push keys. A control that cannot
                  work is worse than no control. */}
              {clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY ? (
                <ReminderToggle vapidPublicKey={clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY} />
              ) : null}
              <AccountMenu
                displayName={profile?.display_name ?? null}
                email={user.email ?? null}
                provider={user.app_metadata?.provider ?? 'email'}
              />
            </div>
          </div>

          <div className="hero">
            <div>
              <p className="rel">{relative}</p>
              <div className="dayrow">
                <h1>
                  {formatWeekday(day, profile?.locale ?? undefined)}
                  <span className="ddate">{formatDayLong(day, profile?.locale ?? undefined)}</span>
                </h1>
                <nav className="nav" aria-label="Change day">
                  <Link href={`/?d=${addDays(day, -1)}`} aria-label="Previous day">
                    <ChevronLeftIcon />
                  </Link>
                  {/*
                    A link rather than a disabled button when it is already today. v1 disabled the
                    control while it still had focus, which drops focus to <body> and strands a
                    keyboard user (WCAG 2.4.3).
                  */}
                  <Link href="/" aria-disabled={isToday || undefined} tabIndex={isToday ? -1 : undefined}>
                    Today
                  </Link>
                  <Link href={`/?d=${addDays(day, 1)}`} aria-label="Next day">
                    <ChevronRightIcon />
                  </Link>
                </nav>
              </div>
            </div>

            <div>
              <div className="big">
                <b>
                  {progress.done}/{progress.total}
                </b>
                <span>
                  {progress.total === 0
                    ? 'Nothing planned'
                    : progress.done === progress.total
                      ? 'All done'
                      : `done · ${progress.remaining} left`}
                </span>
              </div>
              <div
                className="track"
                role="progressbar"
                aria-label="Tasks done"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress.percent}
                aria-valuetext={`${progress.done} of ${progress.total} done`}
              >
                {/* A unit scale factor, not a width — see .track i in globals.css. */}
                <i style={{ '--p': progress.percent / 100 } as React.CSSProperties} />
              </div>
              <NextUp tasks={dayTasks} day={day} today={today} timeZone={timeZone} doneKeys={[...done]} />
            </div>
          </div>
        </div>
      </header>

      <main className="band" style={{ paddingTop: 'clamp(18px,2.6vw,32px)' }}>
        <div className="wrap grid">
          <DayView
            tasks={dayTasks}
            day={day}
            today={today}
            timeZone={timeZone}
            doneKeys={[...done]}
            loadError={tasksError ? 'Could not load your tasks. Reload the page.' : null}
            rejectedCount={rejected}
            reminderSound={settings.reminderSound}
          />
        </div>
      </main>
    </>
  )
}
