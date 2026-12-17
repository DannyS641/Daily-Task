'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import Link from 'next/link'
import { deleteTaskAction, toggleCompletionAction } from '@/lib/actions/tasks'
import { formatTimeOfDay } from '@/lib/domain/date'
import {
  CATEGORY_LABELS,
  REPEAT_LABELS,
  completionKey,
  dueReminders,
  groupByDayPart,
  hasReminder,
  remindersLabel,
  type Task,
} from '@/lib/domain/task'
import {
  BellIcon,
  CheckIcon,
  CloseIcon,
  EmptyPanelArt,
  PlusIcon,
  RepeatIcon,
} from '@/components/icons'
import { useHoldToConfirm, useMagnetic } from '@/lib/motion'
import { playReminderSound } from '@/lib/sound'
import type { ReminderSound } from '@/lib/domain/settings'
import { TaskForm } from './task-form'
import { Toasts, nextToastId, useToasts } from './toasts'

/**
 * Deletion, behind a deliberate press.
 *
 * The button fills as it is held and fires at the end. Releasing early rewinds it and nothing
 * happens, so a mis-click costs nothing — which is the point, because this is the one action in
 * the app with no undo behind it.
 *
 * The visible label says so. A control that behaves differently from every other button has to
 * announce that in words, not only in motion; "Hold to delete" is the instruction, and
 * aria-describedby repeats the keyboard path for anyone who will not be holding anything.
 */
function HoldToDelete({ onConfirm, deleting }: { onConfirm: () => void; deleting: boolean }) {
  const { holdProps, state } = useHoldToConfirm({ onConfirm, duration: 700, disabled: deleting })

  return (
    <>
      <button
        {...holdProps}
        className="btn danger hold"
        type="button"
        disabled={deleting}
        aria-busy={deleting}
        aria-describedby="hold-help"
      >
        <span className="hold-label">
          {deleting ? 'Deleting…' : state === 'done' ? 'Deleting…' : 'Hold to delete'}
        </span>
      </button>
      <span id="hold-help" className="sr-only">
        Press and hold for most of a second to delete. Releasing early cancels. Activating this
        button with the keyboard deletes immediately.
      </span>
    </>
  )
}

/**
 * The page's primary action, with a slight lean toward an approaching cursor.
 *
 * Reserved for this one button. The pull is a fraction of the distance from centre and capped
 * at six pixels, which is enough to register as responsiveness and not enough to move the
 * target out from under a cursor already travelling toward it — a button that dodges is a
 * worse button. Fine pointers only: on touch there is no approach to respond to.
 */
function MagneticButton({
  children,
  className = 'btn pri',
  onActivate,
  type = 'button',
}: {
  children: React.ReactNode
  className?: string
  onActivate: (trigger: HTMLElement) => void
  type?: 'button' | 'submit'
}) {
  const ref = useMagnetic<HTMLButtonElement>()
  return (
    <button
      ref={ref}
      className={`${className} mag`}
      type={type}
      onClick={(e) => onActivate(e.currentTarget)}
    >
      {children}
    </button>
  )
}

/** Tracks the sheet breakpoint. Below it the detail panel is a modal bottom sheet. */
function useIsNarrow() {
  const subscribe = useCallback((cb: () => void) => {
    const mq = window.matchMedia('(max-width: 860px)')
    mq.addEventListener('change', cb)
    return () => mq.removeEventListener('change', cb)
  }, [])
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia('(max-width: 860px)').matches,
    () => false, // server render: assume wide, so the panel is not a dialog in the HTML
  )
}

/**
 * The row badge. Compact on purpose — the row is a scanning surface, not a reading one.
 *
 * "30, 10 min" next to a bell is legible at a glance; "30 and 10 min before" is a sentence that
 * makes the row taller for no extra meaning. The full phrasing is still present for screen
 * readers, via remindersLabel, and in the detail panel.
 */
function shortLeads(leads: readonly number[]): string {
  if (leads.length === 0) return ''
  if (leads.length === 1 && leads[0] === 0) return 'at start'
  const ahead = leads.filter((l) => l !== 0)
  const head = ahead.length ? `${ahead.join(', ')} min` : ''
  return leads.includes(0) ? (head ? `${head}, start` : 'at start') : head
}

type PanelMode = { kind: 'details' } | { kind: 'new' } | { kind: 'edit' } | { kind: 'confirm-delete' }

export function DayView({
  tasks,
  day,
  today,
  timeZone,
  doneKeys,
  loadError,
  rejectedCount,
  reminderSound,
}: {
  tasks: Task[]
  day: string
  today: string
  timeZone: string
  doneKeys: string[]
  loadError: string | null
  rejectedCount: number
  /** The tone for an in-app reminder. Push notifications use the device's own sound. */
  reminderSound: ReminderSound
}) {
  const isNarrow = useIsNarrow()
  const { toasts, push, info, dismiss } = useToasts()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<PanelMode>({ kind: 'details' })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  /*
   * Server state is the source of truth; this mirror exists so a tick responds instantly. It is
   * re-seeded whenever the server sends a new set, so a failed write cannot leave the UI showing
   * a completion the database never recorded.
   *
   * Re-seeded during render rather than in an effect. An effect would commit the stale set,
   * paint it, and only then correct itself — a visible flash of the wrong tick state after every
   * navigation. Setting state during render of this same component makes React discard the
   * in-progress render and redo it before anything reaches the screen.
   */
  const [seed, setSeed] = useState(doneKeys)
  const [localDone, setLocalDone] = useState<Set<string>>(() => new Set(doneKeys))
  if (seed !== doneKeys) {
    setSeed(doneKeys)
    setLocalDone(new Set(doneKeys))
  }

  const selected = useMemo(
    () => tasks.find((t) => t.id === selectedId) ?? null,
    [tasks, selectedId],
  )

  // If the selected task disappears (deleted, or the day changed), fall back cleanly. Same
  // reasoning as above: during render, so the panel never paints pointing at a task that is gone.
  if (selectedId !== null && selected === null && mode.kind !== 'new') {
    setSelectedId(null)
    if (mode.kind !== 'details') setMode({ kind: 'details' })
  }

  /* -------------------------------------------------------------- */
  /* Focus management                                                */
  /* -------------------------------------------------------------- */

  const panelRef = useRef<HTMLElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  const openPanel = useCallback(
    (next: PanelMode, trigger?: HTMLElement | null) => {
      const source = trigger ?? (document.activeElement as HTMLElement | null)
      returnFocusRef.current = source

      /*
       * Record where the panel is being opened from, so its content can arrive from that point
       * rather than simply appearing. Measured here, at the moment of the click, because this
       * is the only place both elements are on screen and settled — reading it during the
       * animation would mean measuring a box that is already moving.
       *
       * Written straight to the node rather than held in state: it is a presentational detail
       * that changes on every open, and routing it through a render would re-render the whole
       * list to move a transform origin.
       */
      const panel = panelRef.current
      if (panel && source) {
        const p = panel.getBoundingClientRect()
        const t = source.getBoundingClientRect()
        if (p.height > 0) {
          const pct = ((t.top + t.height / 2 - p.top) / p.height) * 100
          panel.style.setProperty('--origin', `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`)
        }
      }

      setMode(next)
      setSheetOpen(true)
    },
    [],
  )

  const closePanel = useCallback(() => {
    setSheetOpen(false)
    setMode({ kind: 'details' })
    // Put focus back where it came from. v1 never did this, so dismissing the sheet dropped
    // focus to <body> and a keyboard user restarted from the top of the page (WCAG 2.4.3).
    const target = returnFocusRef.current
    returnFocusRef.current = null
    if (target?.isConnected) target.focus()
  }, [])

  // Escape closes the sheet. Only while it is actually a modal, so Escape does not swallow
  // anything on the desktop layout where the panel is just a column.
  useEffect(() => {
    if (!isNarrow || !sheetOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closePanel()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isNarrow, sheetOpen, closePanel])

  /*
   * The page header is outside this component's tree but sits directly behind the sheet, so the
   * `inert` on the task list below cannot reach it. Without this, Tab leaves the open sheet and
   * lands on the day navigation and the account menu — controls the sheet is covering.
   *
   * Touching the DOM directly is the trade here: lifting sheet state up to the page just to
   * pass one boolean down to a sibling would put a client boundary around the whole header.
   */
  useEffect(() => {
    if (!isNarrow || !sheetOpen) return
    const header = document.querySelector('header')
    if (!header) return
    header.inert = true
    return () => {
      header.inert = false
    }
  }, [isNarrow, sheetOpen])

  // Move focus into the sheet when it opens, so the next Tab is inside the dialog rather than
  // behind it. The form focuses its own first field, so skip it there.
  useEffect(() => {
    if (!isNarrow || !sheetOpen) return
    if (mode.kind === 'new' || mode.kind === 'edit') return
    const el = panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')
    el?.focus()
  }, [isNarrow, sheetOpen, mode.kind])

  const confirmRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mode.kind === 'confirm-delete') confirmRef.current?.focus()
  }, [mode.kind])

  /* -------------------------------------------------------------- */
  /* Mutations                                                       */
  /* -------------------------------------------------------------- */

  const toggleDone = useCallback(
    async (task: Task) => {
      const key = completionKey(task.id, day)
      const wasDone = localDone.has(key)

      setLocalDone((prev) => {
        const next = new Set(prev)
        if (wasDone) next.delete(key)
        else next.add(key)
        return next
      })

      const fd = new FormData()
      fd.set('taskId', task.id)
      fd.set('day', day)
      fd.set('done', String(!wasDone))

      const result = await toggleCompletionAction(fd)
      if (result.error) {
        // Put it back and say so. The whole point of the audit's worst finding was a UI that
        // reported success for a write that never happened.
        setLocalDone((prev) => {
          const next = new Set(prev)
          if (wasDone) next.add(key)
          else next.delete(key)
          return next
        })
        info(result.error)
      }
    },
    [day, localDone, info],
  )

  const doDelete = useCallback(async () => {
    if (!selected) return
    setDeleting(true)
    const fd = new FormData()
    fd.set('id', selected.id)
    const result = await deleteTaskAction(fd)
    setDeleting(false)

    if (result.error) {
      info(result.error)
      return
    }
    setSelectedId(null)
    closePanel()
    info('Task deleted.')
  }, [selected, closePanel, info])

  /* -------------------------------------------------------------- */
  /* Reminders                                                       */
  /* -------------------------------------------------------------- */

  const firedRef = useRef<Set<string>>(new Set())
  const snoozedRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    if (day !== today) return

    const check = () => {
      const now = new Date()

      // Re-fire anything snoozed whose ten minutes are up.
      for (const [key, at] of snoozedRef.current) {
        if (at <= now.getTime()) {
          snoozedRef.current.delete(key)
          firedRef.current.delete(key)
        }
      }

      const due = dueReminders({
        tasks,
        done: localDone,
        today,
        now,
        timeZone,
        windowMs: 15 * 60_000,
        alreadyFired: firedRef.current,
      })

      /*
       * One sound per check, not one per reminder.
       *
       * Two tasks due in the same sweep would otherwise overlap their tones into a chord, and
       * four would be a noise. The toasts still appear individually; the sound is a single
       * "something is due" signal.
       */
      let sounded = false

      for (const r of due) {
        if (snoozedRef.current.has(r.key)) continue
        firedRef.current.add(r.key)
        if (!sounded) {
          sounded = true
          playReminderSound(reminderSound)
        }
        push({
          kind: 'reminder',
          id: nextToastId(),
          taskId: r.task.id,
          day: r.day,
          title: r.task.title,
          details: r.task.details,
          when: formatTimeOfDay(r.task.time),
          heading: 'Reminder',
        })
      }
    }

    check()
    const id = setInterval(check, 30_000)
    const onVisible = () => {
      if (!document.hidden) check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tasks, localDone, today, day, timeZone, push, reminderSound])

  const snooze = useCallback(
    (toastId: string) => {
      const t = toasts.find((x) => x.id === toastId)
      if (t && t.kind === 'reminder') {
        snoozedRef.current.set(`${t.taskId}@${t.day}`, Date.now() + 10 * 60_000)
      }
      dismiss(toastId)
      info('Snoozed for 10 minutes.')
    },
    [toasts, dismiss, info],
  )

  const completeFromToast = useCallback(
    (taskId: string, _day: string, toastId: string) => {
      const task = tasks.find((t) => t.id === taskId)
      if (task) void toggleDone(task)
      dismiss(toastId)
    },
    [tasks, toggleDone, dismiss],
  )

  /* -------------------------------------------------------------- */
  /* Render                                                          */
  /* -------------------------------------------------------------- */

  /*
   * Split by completion first, then group what is left by part of day.
   *
   * Derived during render from the same localDone the rows read, so a tick moves a task between
   * the two sections immediately rather than waiting for the server round trip — and a failed
   * write moves it back, because toggleDone restores localDone on error.
   */
  const pending = tasks.filter((t) => !localDone.has(completionKey(t.id, day)))
  const completed = tasks.filter((t) => localDone.has(completionKey(t.id, day)))
  const pendingGroups = groupByDayPart(pending)

  /*
   * One row. Extracted because it is now rendered from two places — the outstanding list and the
   * done list — and duplicating seventy lines of JSX is how the two drift apart.
   */
  const renderTask = (task: Task) => {
    const done = localDone.has(completionKey(task.id, day))
    const timeLabel = task.time ? formatTimeOfDay(task.time) : 'Any time'
    return (
      <li
        className="task"
        key={task.id}
        data-done={done}
        data-selected={task.id === selectedId}
      >
        {/*
          A real button, not a focusable <li> with a nested button inside it.
          v1's row had tabindex=0 and no role, so assistive technology announced
          a focusable element of no known kind containing another control.
        */}
        <button
          type="button"
          className="open"
          onClick={(e) => {
            setSelectedId(task.id)
            openPanel({ kind: 'details' }, e.currentTarget)
          }}
        >
          <span className="tx">
            {/*
              Title and time share one line, time flush right. The time used to
              sit in its own left-hand column, which pushed every title in the
              list rightwards and made the start time compete with the thing the
              user is actually scanning for.
            */}
            <span className="trow">
              <span className="tt">{task.title}</span>
              <span className="tm">
                {task.time ? timeLabel : 'Any time'}
              </span>
            </span>
            {task.details ? <span className="dd">{task.details}</span> : null}

            {/*
              Always rendered, at every width. This block used to be
              `display: none` below 600px, which removed it from the
              accessibility tree as well — so on a phone the reminder and the
              repeat rule were unavailable to everyone, sighted or not.
            */}
            <span className="mt">
              {hasReminder(task) ? (
                <span className="tag">
                  <BellIcon />
                  <span aria-hidden="true">{shortLeads(task.remindLeads)}</span>
                  <span className="sr-only">
                    Reminder {remindersLabel(task.remindLeads)}
                  </span>
                </span>
              ) : null}
              {task.repeat !== 'once' ? (
                <span className="tag">
                  <RepeatIcon />
                  <span aria-hidden="true">{REPEAT_LABELS[task.repeat]}</span>
                  <span className="sr-only">
                    Repeats: {REPEAT_LABELS[task.repeat]}
                  </span>
                </span>
              ) : null}
              <span className="chip">{CATEGORY_LABELS[task.category]}</span>
            </span>
          </span>
        </button>

        {/*
          Completing a task is the one moment in this app worth animating properly, so the tick
          is the one control that gets an expressive treatment: the fill rises into the circle
          like liquid, with a crest that settles, and the ring squashes as it takes it.

          <i> is the fill, clipped by the circle and masked by a wave; everything it does is
          transform and opacity on a composited layer. The tick itself is unchanged markup —
          aria-pressed still carries the state, so none of this is load-bearing.
        */}
        <button
          type="button"
          className="chk"
          aria-pressed={done}
          aria-label={`Done: ${task.title}`}
          onClick={() => void toggleDone(task)}
        >
          <span>
            <i aria-hidden="true" />
            <CheckIcon />
          </span>
        </button>
      </li>
    )
  }


  const sheetIsModal = isNarrow && sheetOpen

  /*
   * A day that has already gone by takes no new tasks.
   *
   * Enforced in the action and again by a trigger in migration 0004 — this is the third layer,
   * and the only one whose job is to stop the user reaching a rejection in the first place.
   * Existing tasks on a past day stay fully usable: they can be opened, edited, ticked off and
   * deleted, because the restriction is on creating history, not on correcting it.
   */
  const isPastDay = day < today

  return (
    <>
      {/*
       * Inert while the bottom sheet is open.
       *
       * The sheet already carried role="dialog" + aria-modal, which hides the page behind it
       * from assistive technology — but aria-modal says nothing about the tab order. Tabbing
       * out of the sheet walked into the task list underneath, where every control is fully
       * covered by the sheet and the scrim: focus goes somewhere the user cannot see it
       * (WCAG 2.2, 2.4.11 Focus Not Obscured). `inert` is the half that was missing.
       */}
      <section inert={sheetIsModal}>
        <div className="lh">
          <h2>Tasks</h2>
          <span className="status">
            {rejectedCount > 0
              ? `${rejectedCount} task${rejectedCount === 1 ? '' : 's'} could not be read`
              : 'Saved to your account'}
          </span>
          {isPastDay ? null : (
            <MagneticButton
              onActivate={(trigger) => {
                setSelectedId(null)
                openPanel({ kind: 'new' }, trigger)
              }}
            >
              <PlusIcon />
              New task
            </MagneticButton>
          )}
        </div>

        {loadError ? (
          <div className="banner" role="alert">
            <p>{loadError}</p>
          </div>
        ) : null}

        {tasks.length === 0 ? (
          <div className="none">
            {isPastDay ? (
              <>
                <p>
                  <b>Nothing was planned for this day.</b>
                </p>
                <p className="mute">
                  This day has passed, so nothing new can be added to it. You can still open
                  anything that was here, and today is always a click away.
                </p>
                <div className="acts">
                  <Link className="btn" href="/">
                    Go to today
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p>
                  <b>Nothing planned for this day.</b>
                </p>
                <p className="mute">Add a task with a time to get a reminder when it is due.</p>
                <div className="acts">
                  <MagneticButton
                    onActivate={(trigger) => {
                      setSelectedId(null)
                      openPanel({ kind: 'new' }, trigger)
                    }}
                  >
                    <PlusIcon />
                    Add a task
                  </MagneticButton>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {/*
              Two sections: what is left, and what is finished.
              Outstanding work keeps its morning/afternoon/evening grouping, because that is what
              you plan against. Completed tasks collapse into one list at the bottom — once a
              thing is done, when it was scheduled stops mattering, and leaving it in place made
              the list look fuller than the day actually was.
            */}
            {pending.length > 0 ? (
              <section className="sect" aria-labelledby="sect-todo">
                <h3 className="secth" id="sect-todo">
                  Yet to do
                  <span>{pending.length} left</span>
                </h3>
                {pendingGroups.map((group) => (
                  <section className="grp" key={group.part}>
                    <h4>{group.label}</h4>
                    <ul>{group.tasks.map(renderTask)}</ul>
                  </section>
                ))}
              </section>
            ) : (
              <p className="alldone" role="status">
                Everything planned for this day is done.
              </p>
            )}

            {completed.length > 0 ? (
              <section className="sect done-sect" aria-labelledby="sect-done">
                <h3 className="secth" id="sect-done">
                  Done
                  <span>{completed.length}</span>
                </h3>
                <ul>{completed.map(renderTask)}</ul>
              </section>
            ) : null}
          </>
        )}
      </section>

      <aside
        ref={panelRef}
        className="panel"
        data-open={isNarrow ? sheetOpen : true}
        aria-label="Task details"
        {...(isNarrow
          ? {
              role: 'dialog' as const,
              'aria-modal': true as const,
              // Out of the tab order entirely when closed, not merely invisible.
              inert: !sheetOpen,
            }
          : {})}
      >
        {mode.kind === 'new' || (mode.kind === 'edit' && selected) ? (
          <TaskForm
            task={mode.kind === 'edit' ? selected : null}
            day={day}
            today={today}
            showClose={isNarrow}
            onCancel={closePanel}
            onSaved={(message) => {
              info(message)
              closePanel()
            }}
          />
        ) : selected ? (
          <>
            <div className="ph">
              <span className="chip">{CATEGORY_LABELS[selected.category]}</span>
              {localDone.has(completionKey(selected.id, day)) ? (
                <span className="chip">Done</span>
              ) : null}
              {isNarrow ? (
                <button
                  type="button"
                  className="close"
                  onClick={closePanel}
                  aria-label="Close"
                  data-autofocus
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>

            <p className="sec">Title</p>
            <h2>{selected.title}</h2>

            <dl className="meta">
              <div>
                <dt>Time</dt>
                <dd>{selected.time ? formatTimeOfDay(selected.time) : 'Any time'}</dd>
              </div>
              <div>
                <dt>Reminder</dt>
                <dd>{selected.time ? remindersLabel(selected.remindLeads) : 'Add a time'}</dd>
              </div>
              <div>
                <dt>Repeats</dt>
                <dd>{REPEAT_LABELS[selected.repeat]}</dd>
              </div>
            </dl>

            <p className="sec">Details</p>
            <p className="det">
              {selected.details ? selected.details : <span className="mute">No details added.</span>}
            </p>

            {mode.kind === 'confirm-delete' ? (
              <div
                className="confirm"
                ref={confirmRef}
                tabIndex={-1}
                role="alertdialog"
                aria-label="Confirm delete"
              >
                <p>
                  Delete “{selected.title}”
                  {selected.repeat !== 'once' ? ' from every day it repeats' : ''}? This cannot be
                  undone.
                </p>
                <div className="acts">
                  <HoldToDelete onConfirm={() => void doDelete()} deleting={deleting} />
                  <button
                    className="btn"
                    type="button"
                    onClick={() => setMode({ kind: 'details' })}
                    disabled={deleting}
                  >
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <div className="acts">
                <button className="btn pri" type="button" onClick={() => void toggleDone(selected)}>
                  {localDone.has(completionKey(selected.id, day)) ? (
                    'Mark not done'
                  ) : (
                    <>
                      <CheckIcon />
                      Mark done
                    </>
                  )}
                </button>
                <button className="btn" type="button" onClick={() => setMode({ kind: 'edit' })}>
                  Edit
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => setMode({ kind: 'confirm-delete' })}
                >
                  Delete
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="ph">
              <span className="lbl">Details</span>
              {isNarrow ? (
                <button
                  type="button"
                  className="close"
                  onClick={closePanel}
                  aria-label="Close"
                  data-autofocus
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>
            <div className="empty">
              <EmptyPanelArt />
              <h2>Pick a task</h2>
              <p>Select a task in the list to see its details here, or add a new one.</p>
              <div className="acts">
                <button
                  className="btn pri"
                  type="button"
                  onClick={(e) => openPanel({ kind: 'new' }, e.currentTarget)}
                >
                  <PlusIcon />
                  New task
                </button>
              </div>
            </div>
          </>
        )}
      </aside>

      {isNarrow && sheetOpen ? (
        <div className="scrim" onClick={closePanel} aria-hidden="true" />
      ) : null}

      <Toasts
        toasts={toasts}
        onDismiss={dismiss}
        onComplete={completeFromToast}
        onSnooze={snooze}
      />
    </>
  )
}
