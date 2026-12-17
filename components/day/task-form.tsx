'use client'

import { useActionState, useEffect, useId, useRef, useState } from 'react'
import {
  createTaskAction,
  updateTaskAction,
  type TaskActionState,
} from '@/lib/actions/tasks'
import {
  CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_REMIND_LEADS,
  REMINDER_LEADS,
  REPEATS,
  REPEAT_LABELS,
  TITLE_MAX,
  DETAILS_MAX,
  reminderLabel,
  type Repeat,
  type Task,
} from '@/lib/domain/task'
import { CloseIcon } from '@/components/icons'
import { useGlidingPill } from '@/lib/motion'

const EMPTY: TaskActionState = {}

/** Next half-hour boundary, used as the default start time for a new task. */
function defaultTime(): string {
  const now = new Date()
  let m = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 30) * 30
  if (m >= 1440) m = 1410 // 23:30, rather than rolling into tomorrow
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export function TaskForm({
  task,
  day,
  today,
  onSaved,
  onCancel,
  showClose,
}: {
  task: Task | null
  day: string
  /** Today in the owner's zone. The floor for a new task's date. */
  today: string
  onSaved: (message: string) => void
  onCancel: () => void
  showClose: boolean
}) {
  const isEdit = task !== null
  const [state, action, pending] = useActionState(
    isEdit ? updateTaskAction : createTaskAction,
    EMPTY,
  )

  const [repeat, setRepeat] = useState<Repeat>(task?.repeat ?? 'once')
  /*
   * The category control is the app's one segmented control, so it gets one selection pill that
   * travels rather than each option switching its own background on and off. The hook measures
   * the checked label and publishes its box; the gliding is CSS.
   */
  const categoryRef = useGlidingPill<HTMLDivElement>()
  const titleRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  // Focus the first field when the form opens. Deliberately not conditioned on screen width:
  // v1 skipped this on narrow screens, which left the bottom sheet open with focus still behind
  // it on the page underneath.
  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  useEffect(() => {
    if (state.ok) onSaved(isEdit ? 'Task updated.' : 'Task added.')
  }, [state.ok, state, isEdit, onSaved])

  const err = state.fieldErrors

  return (
    <form action={action} noValidate>
      <div className="ph">
        <span className="lbl">{isEdit ? 'Edit task' : 'New task'}</span>
        {showClose ? (
          <button type="button" className="close" onClick={onCancel} aria-label="Close">
            <CloseIcon />
          </button>
        ) : null}
      </div>

      {isEdit ? <input type="hidden" name="id" value={task.id} /> : null}

      <div className="sect">
        <label htmlFor={`${ids}-title`}>Title</label>
        <input
          ref={titleRef}
          id={`${ids}-title`}
          className="f-title"
          name="title"
          maxLength={TITLE_MAX}
          placeholder="What needs doing?"
          defaultValue={task?.title ?? ''}
          autoComplete="off"
          aria-invalid={err?.title ? true : undefined}
          aria-describedby={err?.title ? `${ids}-title-err` : undefined}
        />
        {err?.title ? (
          <p className="err" id={`${ids}-title-err`}>
            {err.title}
          </p>
        ) : null}
      </div>

      <div className="sect">
        <label htmlFor={`${ids}-details`}>Details</label>
        <textarea
          id={`${ids}-details`}
          name="details"
          maxLength={DETAILS_MAX}
          placeholder="Notes, steps, links or people involved"
          defaultValue={task?.details ?? ''}
        />
      </div>

      <div className="row2">
        <div>
          <label htmlFor={`${ids}-time`}>Time</label>
          <input
            id={`${ids}-time`}
            type="time"
            name="time"
            defaultValue={task ? (task.time ?? '') : defaultTime()}
            aria-invalid={err?.time ? true : undefined}
            aria-describedby={err?.time ? `${ids}-time-err` : undefined}
          />
          {err?.time ? (
            <p className="err" id={`${ids}-time-err`}>
              {err.time}
            </p>
          ) : null}
        </div>
        <div>
          <label htmlFor={`${ids}-date`}>{repeat === 'once' ? 'Date' : 'Starts'}</label>
          {/*
            min stops the picker offering days that are already gone — the browser greys them
            out and refuses them on submit, so the restriction is visible in the control rather
            than arriving as an error after the fact.

            Only for a new task. Editing an existing one keeps whatever date it already has,
            including a past one: a floor here would make a task created last week unsaveable
            the moment anyone opened it to fix a typo.
          */}
          <input
            id={`${ids}-date`}
            type="date"
            name="date"
            min={isEdit ? undefined : today}
            defaultValue={task?.startDate ?? day}
            aria-describedby={isEdit ? undefined : `${ids}-date-note`}
            aria-invalid={err?.date ? true : undefined}
          />
          {isEdit ? null : (
            <p className="hint" id={`${ids}-date-note`}>
              Today or later.
            </p>
          )}
          {err?.date ? (
            <p className="err" id={`${ids}-date-err`}>
              {err.date}
            </p>
          ) : null}
        </div>
      </div>

      <div className="row2">
        {/*
          Checkboxes, not a select: a task can have more than one reminder, and a new task gets
          two by default — thirty minutes out to decide to wrap up, ten to actually move.

          A real <fieldset> with a <legend>, because this is one question with several answers.
          Grouping it with a plain <p> label would leave a screen reader announcing six unrelated
          checkboxes with no idea what they belong to.
        */}
        <fieldset className="leads">
          <legend>Remind me</legend>
          <div className="leadrow">
            {REMINDER_LEADS.map((lead) => (
              <label key={lead} className="lead" htmlFor={`${ids}-remind-${lead}`}>
                <input
                  type="checkbox"
                  id={`${ids}-remind-${lead}`}
                  name="remind"
                  value={String(lead)}
                  defaultChecked={
                    task ? task.remindLeads.includes(lead) : DEFAULT_REMIND_LEADS.includes(lead)
                  }
                />
                <span>{reminderLabel(lead)}</span>
              </label>
            ))}
          </div>
          <p className="hint">
            Leave them all unticked for no reminder. A reminder needs a start time.
          </p>
        </fieldset>
        <div>
          <label htmlFor={`${ids}-repeat`}>Repeats</label>
          <select
            id={`${ids}-repeat`}
            name="repeat"
            defaultValue={task?.repeat ?? 'once'}
            onChange={(e) => setRepeat(e.target.value as Repeat)}
          >
            {REPEATS.map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Only meaningful for a repeating task, so it appears only then. A one-off with an end
          date is rejected by a database constraint anyway. */}
      {repeat !== 'once' ? (
        <div className="sect">
          <label htmlFor={`${ids}-end`}>Stops repeating after (optional)</label>
          <input
            id={`${ids}-end`}
            type="date"
            name="endDate"
            defaultValue={task?.endDate ?? ''}
            aria-invalid={err?.endDate ? true : undefined}
            aria-describedby={err?.endDate ? `${ids}-end-err` : undefined}
          />
          {err?.endDate ? (
            <p className="err" id={`${ids}-end-err`}>
              {err.endDate}
            </p>
          ) : null}
        </div>
      ) : null}

      <fieldset className="seg">
        <legend>Category</legend>
        <div ref={categoryRef}>
          {/* The travelling selection. Decorative: the checked radio carries the real state. */}
          <span className="seg-pill" aria-hidden="true" />
          {CATEGORIES.map((c) => (
            <label key={c}>
              <input
                type="radio"
                name="category"
                value={c}
                defaultChecked={(task?.category ?? 'work') === c}
              />
              <span>{CATEGORY_LABELS[c]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <p className="hint">
        Reminders need a start time. They appear in the app while it is open, and arrive as
        notifications if you have turned those on.
      </p>

      <div aria-live="polite">
        {state.error ? (
          <p className="err" role="alert">
            {state.error}
          </p>
        ) : null}
      </div>

      <div className="acts">
        <button className="btn pri" type="submit" disabled={pending} aria-busy={pending}>
          {pending ? 'Saving…' : isEdit ? 'Save changes' : 'Add task'}
        </button>
        <button className="btn" type="button" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  )
}
