'use client'

import { useActionState, useSyncExternalStore } from 'react'
import { updateTimeZoneAction, type SettingsState } from '@/lib/actions/settings'
import { GlobeIcon } from '@/components/icons'

const EMPTY: SettingsState = {}

/*
 * The browser's zone, read once.
 *
 * useSyncExternalStore rather than an effect: the zone cannot change while the page is open, so
 * there is nothing to subscribe to, but the server has no zone to report and the client does.
 * That difference — one value on the server, another on the client — is exactly what this hook
 * exists to express, and it keeps the value out of the first server render instead of setting
 * state after mount to correct it.
 *
 * getSnapshot must return a stable reference, so the lookup is memoised; it is a string, but
 * recomputing it would still allocate a new Intl formatter on every render.
 */
let zone: string | null | undefined
function detectedZone(): string | null {
  if (zone === undefined) {
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null
    } catch {
      zone = null
    }
  }
  return zone
}
const subscribeNever = () => () => {}

/**
 * The time zone the account uses to decide what "today" means.
 *
 * This is not cosmetic. It decides which day a task belongs to, when a reminder fires, and
 * which dates the app will refuse as being in the past — so it is shown rather than hidden, and
 * it says what it affects.
 *
 * The browser's zone is offered as a one-click fix when the two disagree, which is the only
 * case where anyone needs this control: the app already syncs the zone silently on load, so a
 * mismatch here means that sync failed or the user deliberately pinned a different one.
 */
export function TimeZoneCard({ saved }: { saved: string }) {
  const [state, action, pending] = useActionState(updateTimeZoneAction, EMPTY)
  const detected = useSyncExternalStore(subscribeNever, detectedZone, () => null)

  const differs = detected !== null && detected !== saved

  return (
    <section className="set-group">
      <div className="set-head">
        <span className="set-ico" aria-hidden="true">
          <GlobeIcon size={18} />
        </span>
        <div>
          <h2>Time zone</h2>
          <p className="set-note">
            Decides which day a task belongs to, when its reminders fire, and which dates count
            as already past.
          </p>
        </div>
      </div>

      <div className="set-body">
      <dl className="set-kv">
        <div>
          <dt>Account</dt>
          <dd>{saved}</dd>
        </div>
        <div>
          <dt>This device</dt>
          <dd>{detected ?? 'Not detected'}</dd>
        </div>
      </dl>

      {differs ? (
        <form action={action}>
          <input type="hidden" name="timeZone" value={detected} />
          <p className="set-note">
            They do not match. Your days are currently measured in <strong>{saved}</strong>.
          </p>
          <button className="btn pri" type="submit" disabled={pending}>
            {pending ? 'Saving…' : `Use ${detected}`}
          </button>
        </form>
      ) : (
        <p className="set-ok-line">
          <span aria-hidden="true" />
          Matching. Nothing to do.
        </p>
      )}

      <div aria-live="polite">
        {state.error ? <p className="err">{state.error}</p> : null}
        {state.fieldErrors?.timeZone ? <p className="err">{state.fieldErrors.timeZone}</p> : null}
        {state.ok && state.notice ? <p className="ok-note">{state.notice}</p> : null}
      </div>
      </div>
    </section>
  )
}
