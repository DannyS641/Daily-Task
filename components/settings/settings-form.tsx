'use client'

import { useActionState, useEffect, useId, useState } from 'react'
import { updateSettingsAction, type SettingsState } from '@/lib/actions/settings'
import {
  DISPLAY_NAME_MAX,
  REMINDER_SOUNDS,
  REMINDER_SOUND_HINTS,
  REMINDER_SOUND_LABELS,
  THEMES,
  THEME_LABELS,
  THEME_STORAGE_KEY,
  type ReminderSound,
  type Settings,
  type Theme,
} from '@/lib/domain/settings'
import { playReminderSound } from '@/lib/sound'
import { ContrastIcon, PlayIcon, SpeakerIcon, UserIcon } from '@/components/icons'

const EMPTY: SettingsState = {}

/**
 * Applies a theme to the document and remembers it locally.
 *
 * Two places need to agree: the profile row, which follows the account to other devices, and
 * localStorage, which the blocking script in the root layout reads before the first paint. The
 * row is the source of truth; the local copy exists purely so the next load does not flash.
 */
function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', theme)

  try {
    if (theme === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
    else localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Private mode, or storage disabled. The theme still applies for this page.
  }
}

/**
 * A card: an icon, a heading, a sentence saying what the setting actually affects, then the
 * control. The same shape every time, so the page is scanned once and understood, rather than
 * being re-read section by section.
 */
function Card({
  icon,
  title,
  blurb,
  children,
}: {
  icon: React.ReactNode
  title: string
  blurb: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="set-group">
      <div className="set-head">
        <span className="set-ico" aria-hidden="true">
          {icon}
        </span>
        <div>
          <h2>{title}</h2>
          <p className="set-note">{blurb}</p>
        </div>
      </div>
      <div className="set-body">{children}</div>
    </section>
  )
}

export function SettingsForm({ settings }: { settings: Settings }) {
  const [state, action, pending] = useActionState(updateSettingsAction, EMPTY)
  const ids = useId()

  /*
   * Every field is controlled, for two reasons that both matter more than the small amount of
   * state. Theme and sound take effect as you choose them — picking a theme and only seeing it
   * after a round trip makes the control feel broken — and knowing the current value of all
   * three is what lets the page say whether anything is actually unsaved.
   */
  const savedName = settings.displayName ?? ''
  const [name, setName] = useState(savedName)
  const [theme, setTheme] = useState<Theme>(settings.theme)
  const [sound, setSound] = useState<ReminderSound>(settings.reminderSound)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  /*
   * If the save fails, the preview is a lie: the page is showing a theme the account does not
   * have. Put it back to whatever the server last confirmed.
   *
   * This is done while rendering the result rather than in an effect. React supports adjusting
   * state during render when the new value is derived from a prop or a previous render's value,
   * and it is the right tool here: an effect would paint the wrong theme first and correct it
   * afterwards, so a failed save would flash the theme you did not get.
   */
  const [seenState, setSeenState] = useState(state)
  if (seenState !== state) {
    setSeenState(state)
    if (state.error) {
      setTheme(settings.theme)
      setSound(settings.reminderSound)
    }
  }

  const dirty = name !== savedName || theme !== settings.theme || sound !== settings.reminderSound

  const revert = () => {
    setName(savedName)
    setTheme(settings.theme)
    setSound(settings.reminderSound)
  }

  return (
    <form className="af set-form" action={action}>
      <Card
        icon={<UserIcon size={18} />}
        title="Your name"
        blurb="Shown in the header. Leave it empty and your email address is used instead."
      >
        <label htmlFor={`${ids}-name`}>Display name</label>
        <input
          id={`${ids}-name`}
          name="displayName"
          type="text"
          autoComplete="name"
          maxLength={DISPLAY_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="First and last name"
          aria-invalid={state.fieldErrors?.displayName ? true : undefined}
        />
        {state.fieldErrors?.displayName ? (
          <p className="err">{state.fieldErrors.displayName}</p>
        ) : null}
      </Card>

      <Card
        icon={<ContrastIcon size={18} />}
        title="Appearance"
        blurb="Applies to this device the moment you pick it, and to your other devices next time you open the app."
      >
        {/*
          Swatches rather than three words. A theme is a thing you look at, so the control shows
          what you are choosing; the previews use fixed colours on purpose, because a light
          swatch that followed the current theme would be dark in dark mode and preview nothing.
        */}
        <fieldset className="themes">
          <legend className="sr-only">Appearance</legend>
          {THEMES.map((t) => (
            <label className="theme" key={t}>
              <input
                type="radio"
                name="theme"
                value={t}
                checked={theme === t}
                onChange={() => setTheme(t)}
              />
              <span className="theme-chip" data-scheme={t} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="theme-name">{THEME_LABELS[t]}</span>
            </label>
          ))}
        </fieldset>
      </Card>

      <Card
        icon={<SpeakerIcon size={18} />}
        title="Reminder sound"
        blurb={
          <>
            Played when a reminder comes due <strong>while the app is open</strong>. Notifications
            that arrive when it is closed use your device&rsquo;s own notification sound — the web
            gives no way to change that, on any browser.
          </>
        }
      >
        {/*
          A list, not a row of pills: each tone gets a line of its own saying what it sounds
          like, and its own play button. Selecting also plays it — the change event is a real
          gesture, so the audio context is allowed to start — but the separate button is what
          lets you hear a tone again without re-picking it.
        */}
        <fieldset className="snds">
          <legend className="sr-only">Reminder sound</legend>
          {REMINDER_SOUNDS.map((s) => (
            <div className="snd-row" key={s}>
              <label className="snd">
                <input
                  type="radio"
                  name="reminderSound"
                  value={s}
                  checked={sound === s}
                  onChange={() => {
                    setSound(s)
                    playReminderSound(s)
                  }}
                />
                <span className="snd-mark" aria-hidden="true" />
                <span className="snd-text">
                  <b>{REMINDER_SOUND_LABELS[s]}</b>
                  <small>{REMINDER_SOUND_HINTS[s]}</small>
                </span>
              </label>
              {s === 'none' ? null : (
                <button
                  type="button"
                  className="ibtn sm"
                  onClick={() => playReminderSound(s)}
                  aria-label={`Play ${REMINDER_SOUND_LABELS[s]}`}
                  data-tip="Play"
                  data-tip-align="end"
                >
                  <PlayIcon />
                </button>
              )}
            </div>
          ))}
        </fieldset>
      </Card>

      <div aria-live="polite" aria-atomic="true">
        {state.error ? <p className="err">{state.error}</p> : null}
        {state.ok && state.notice ? <p className="ok-note">{state.notice}</p> : null}
      </div>

      {/*
        The save bar, stuck to the bottom of the viewport and always present.

        A Save button parked at the end of a long page is a button you scroll past and forget,
        which is how a changed setting ends up not saved. It is deliberately not hidden until
        something changes: an affordance that only appears once you have already done the right
        thing is no help to someone who cannot work out how to save at all.

        The text is a live region because the bar is often below the control being changed — on
        a phone it may be the only part of the form in view, and "unsaved changes" appearing
        there is the feedback that something registered.
      */}
      <div className="savebar" data-show={dirty || undefined}>
        <p className="savebar-txt" role="status" aria-live="polite">
          {pending
            ? 'Saving…'
            : dirty
              ? 'You have unsaved changes'
              : 'Everything here is saved'}
        </p>
        <button
          className="btn ghost"
          type="button"
          onClick={revert}
          disabled={!dirty || pending}
        >
          Undo
        </button>
        <button
          className="btn pri prog"
          type="submit"
          disabled={!dirty || pending}
          data-pending={pending || undefined}
        >
          <span className="prog-label">{pending ? 'Saving…' : 'Save changes'}</span>
        </button>
      </div>
    </form>
  )
}
