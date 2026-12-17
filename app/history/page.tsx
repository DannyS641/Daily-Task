import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient, getUser } from '@/lib/supabase/server'
import { isValidTimeZone, todayIn } from '@/lib/domain/date'
import { completionSetFrom, taskFromRow, type Task } from '@/lib/domain/task'
import {
  addMonths,
  firstOfMonth,
  formatMonth,
  lastOfMonth,
  monthOf,
  monthsBetween,
  sameMonth,
  summariseRange,
  totalsOf,
  type MonthKey,
} from '@/lib/domain/history'
import { ArrowLeftIcon, BrandMark, ChevronLeftIcon, ChevronRightIcon, GearIcon } from '@/components/icons'
import { MonthGrid } from '@/components/history/month-grid'

export const metadata: Metadata = { title: 'History' }
export const dynamic = 'force-dynamic'

/**
 * Reads ?m=YYYY-MM, defensively.
 *
 * The bounds are not arbitrary. Below them Date arithmetic in other parts of the app starts
 * disagreeing with itself, and above them someone can ask the summariser to walk an arbitrary
 * number of months — so an out-of-range value falls back to the current month rather than being
 * clamped, because a clamp would silently answer a different question than the one asked.
 */
function parseMonth(value: unknown, fallback: MonthKey): MonthKey {
  if (typeof value !== 'string') return fallback
  const m = /^(\d{4})-(\d{2})$/.exec(value)
  if (!m) return fallback
  const year = Number(m[1])
  const month = Number(m[2])
  if (!Number.isInteger(year) || year < 1970 || year > 2200) return fallback
  if (!Number.isInteger(month) || month < 1 || month > 12) return fallback
  return { year, month }
}

const monthKey = (m: MonthKey) => m.year * 12 + m.month
const monthParam = (m: MonthKey) => `${m.year}-${String(m.month).padStart(2, '0')}`

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>
}) {
  const user = await getUser()
  if (!user) redirect('/sign-in')

  const supabase = await createClient()
  const { data: profile } = await supabase
    .from('profiles')
    .select('time_zone, locale')
    .eq('id', user.id)
    .maybeSingle()

  const timeZone = isValidTimeZone(profile?.time_zone) ? profile.time_zone : 'UTC'
  const locale = profile?.locale ?? undefined
  const today = todayIn(timeZone)
  const thisMonth = monthOf(today)

  const sp = await searchParams
  const month = parseMonth(sp.m, thisMonth)
  const from = firstOfMonth(month)
  const to = lastOfMonth(month)

  /*
   * Two scoped queries, not a full read.
   *
   * Tasks are filtered to those whose window overlaps the month: it must have started on or
   * before the last day, and either never ends or ends on or after the first. A one-off task is
   * caught by the same test because its start and end are the same day.
   *
   * Which days each surviving task actually lands on is then worked out in memory by occursOn —
   * the same function the day view uses, so a month in history and a day viewed live cannot
   * disagree about whether a weekdays-only task ran on a Saturday.
   */
  const { data: taskRows, error: tasksError } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', user.id)
    .lte('start_date', to)
    .or(`end_date.is.null,end_date.gte.${from}`)

  const { data: completionRows } = await supabase
    .from('task_completions')
    .select('task_id, done_on')
    .eq('user_id', user.id)
    .gte('done_on', from)
    .lte('done_on', to)

  /*
   * The oldest task's start date, read on its own so the month picker can be bounded.
   *
   * Without it the picker would either list a fixed span of years — most of them empty — or
   * nothing at all, and the back arrow would keep offering months that cannot contain anything.
   * One row, one column, so it costs about as much as the round trip.
   */
  const { data: earliestRow } = await supabase
    .from('tasks')
    .select('start_date')
    .eq('user_id', user.id)
    .order('start_date', { ascending: true })
    .limit(1)
    .maybeSingle()

  const earliestMonth = earliestRow?.start_date ? monthOf(earliestRow.start_date) : thisMonth
  // A month that is already being viewed stays in the list even if it predates any task, so the
  // picker never shows a selection it does not contain.
  const firstMonth = monthKey(earliestMonth) <= monthKey(month) ? earliestMonth : month
  const pickable = monthsBetween(firstMonth, thisMonth)

  const tasks: Task[] = []
  for (const row of taskRows ?? []) {
    const t = taskFromRow(row)
    if (t) tasks.push(t)
  }

  const done = completionSetFrom(completionRows ?? [])
  const days = summariseRange({ tasks, done, from, to })
  const totals = totalsOf(days)

  const prev = addMonths(month, -1)
  const next = addMonths(month, 1)
  // Nothing to show past the current month: tasks cannot be created in the future's past, and a
  // month of empty cells is not information.
  const atLatest = sameMonth(month, thisMonth)
  const atEarliest = monthKey(prev) < monthKey(firstMonth)

  return (
    <>
      <header className="band top">
        <div className="wrap bar1">
          <Link href="/" className="brand">
            <BrandMark />
            Daily tasks
          </Link>
          <div className="bar-r">
            <Link href="/settings" className="ibtn" aria-label="Settings" data-tip="Settings">
              <GearIcon size={18} />
            </Link>
            <Link
              href="/"
              className="ibtn"
              aria-label="Back to today"
              data-tip="Back to today"
              data-tip-align="end"
            >
              <ArrowLeftIcon size={18} />
            </Link>
          </div>
        </div>
      </header>

      <main className="band">
        <div className="wrap hist-wrap">
          <div className="hist-head">
            <div>
              <p className="rel">History</p>
              <h1>{formatMonth(month, locale)}</h1>
            </div>
            <nav className="nav" aria-label="Change month">
              <Link
                href={`/history?m=${monthParam(prev)}`}
                aria-label="Previous month"
                aria-disabled={atEarliest || undefined}
                tabIndex={atEarliest ? -1 : undefined}
              >
                <ChevronLeftIcon />
              </Link>
              <Link
                href="/history"
                aria-disabled={atLatest || undefined}
                tabIndex={atLatest ? -1 : undefined}
              >
                This month
              </Link>
              <Link
                href={`/history?m=${monthParam(next)}`}
                aria-label="Next month"
                aria-disabled={atLatest || undefined}
                tabIndex={atLatest ? -1 : undefined}
              >
                <ChevronRightIcon />
              </Link>
            </nav>
          </div>

          {/*
            Jumping by year.
            The arrows walk one month at a time, which is right for "last month" and useless for
            "March two years ago". This is a plain GET form, so it works with JavaScript off and
            needs no client component: choosing a month and submitting reloads the page with a new
            ?m=. The list only spans months the account could actually have data in.
          */}
          {pickable.length > 1 ? (
            <form className="hist-jump" action="/history">
              <label htmlFor="hist-m">Jump to</label>
              <select id="hist-m" name="m" defaultValue={monthParam(month)}>
                {pickable.map((m) => (
                  <option key={monthParam(m)} value={monthParam(m)}>
                    {formatMonth(m, locale)}
                  </option>
                ))}
              </select>
              <button className="btn ghost" type="submit">
                Go
              </button>
            </form>
          ) : null}

          {tasksError ? (
            <div className="banner" role="alert">
              <p>Could not load your history. Reload the page.</p>
            </div>
          ) : null}

          <dl className="hist-stats">
            <div>
              <dt>Completed</dt>
              <dd>
                {totals.done}
                <span>/{totals.total}</span>
              </dd>
            </div>
            <div>
              <dt>Of everything planned</dt>
              <dd>
                {totals.percent}
                <span>%</span>
              </dd>
            </div>
            <div>
              <dt>Days with tasks</dt>
              <dd>{totals.activeDays}</dd>
            </div>
            <div>
              <dt>Cleared completely</dt>
              <dd>{totals.perfectDays}</dd>
            </div>
          </dl>

          {totals.total === 0 ? (
            <div className="none">
              <p>
                <b>Nothing planned in {formatMonth(month, locale)}.</b>
              </p>
              <p className="mute">
                Months you have used the app for show a square per day, shaded by how much of it
                you finished.
              </p>
            </div>
          ) : (
            <MonthGrid month={month} days={days} today={today} locale={locale} />
          )}
        </div>
      </main>
    </>
  )
}
