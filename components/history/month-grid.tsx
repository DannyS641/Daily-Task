import Link from 'next/link'
import { parseYmd } from '@/lib/domain/date'
import { intensityOf, leadingBlanks, type DaySummary, type MonthKey } from '@/lib/domain/history'

/**
 * A month as a calendar grid, one square per day, shaded by how much of that day was finished.
 *
 * A server component: it renders from data the page already fetched and has no interactive
 * state, so shipping it to the browser would buy nothing.
 *
 * Shading alone would make the whole screen inaccessible to anyone who cannot separate the
 * steps by eye, so every square also states its counts in text that assistive technology reads,
 * and a day with nothing planned is visibly empty rather than merely pale.
 */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function MonthGrid({
  month,
  days,
  today,
  locale,
}: {
  month: MonthKey
  days: readonly DaySummary[]
  today: string
  locale?: string
}) {
  // Weeks start Monday here, so the two weekend columns sit together at the end where they read
  // as a pair rather than being split across the two edges of the grid.
  const blanks = leadingBlanks(month, 1)
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' })

  return (
    <div>
      <div className="cal-dow" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <ol className="cal-grid">
        {Array.from({ length: blanks }, (_, i) => (
          <li key={`blank-${i}`} className="cal-blank" aria-hidden="true" />
        ))}

        {days.map((d) => {
          const p = parseYmd(d.day)
          const label = p
            ? fmt.format(new Date(Date.UTC(p.y, p.m - 1, p.d)))
            : d.day
          const summary =
            d.total === 0
              ? 'nothing planned'
              : `${d.done} of ${d.total} done`

          return (
            <li key={d.day}>
              <Link
                href={`/?d=${d.day}`}
                className="cal-day"
                data-level={intensityOf(d)}
                data-today={d.day === today || undefined}
                // The visible number alone would announce as a bare digit. This is the whole
                // cell in one phrase, which is what a screen reader needs to make it useful.
                aria-label={`${label}: ${summary}`}
              >
                <span className="cal-num" aria-hidden="true">
                  {p?.d ?? ''}
                </span>
                <span className="cal-count" aria-hidden="true">
                  {d.total > 0 ? `${d.done}/${d.total}` : ''}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>

      {/*
        The key. Without it the shading is a private code — five greens that mean nothing until
        somebody tells you which end is which.
      */}
      <div className="cal-key">
        <span className="mute">Less</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <span key={level} className="cal-swatch" data-level={level} aria-hidden="true" />
        ))}
        <span className="mute">All done</span>
      </div>
    </div>
  )
}
