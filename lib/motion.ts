'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/**
 * Motion primitives.
 *
 * Three hooks, each driving a CSS custom property rather than writing styles itself. That split
 * is the whole design: JavaScript decides *how far through* an interaction is, CSS decides what
 * that looks like. It keeps the visual language in globals.css with the rest of the design
 * system, and it keeps every animation on transform and opacity, which the compositor can run
 * without touching layout.
 *
 * No animation library. The spring curves live in CSS as native `linear()` easings, so the
 * physics costs nothing at runtime and the bundle does not grow.
 */

/**
 * Honours the OS setting, and keeps honouring it if the user changes it mid-session.
 *
 * A media query is external state, so it is read through useSyncExternalStore rather than
 * mirrored into useState from an effect — the same shape useIsNarrow already uses for the sheet
 * breakpoint. Mirroring would render once with the wrong answer and then correct itself, which
 * for this particular setting means a burst of motion arriving at somebody who asked for none.
 */
export function usePrefersReducedMotion(): boolean {
  const subscribe = useCallback((cb: () => void) => {
    const mq = window.matchMedia(REDUCED_MOTION)
    mq.addEventListener('change', cb)
    return () => mq.removeEventListener('change', cb)
  }, [])

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => true, // Server render: assume reduced, so nothing animates before we can ask.
  )
}

/* ------------------------------------------------------------------ */
/* Hold to confirm                                                     */
/* ------------------------------------------------------------------ */

export type HoldState = 'idle' | 'holding' | 'done'

/**
 * Press and hold to fire a destructive action.
 *
 * Two things make this safe rather than merely fashionable. The hold is interruptible — let go
 * early and the fill runs back down, and nothing happened. And it is pointer-only: a keyboard
 * press fires immediately, because somebody using a switch, a head pointer or voice control
 * cannot necessarily sustain a press at all, and gating deletion behind a physical capability
 * is a worse failure than the accidental click this is guarding against. The control already
 * sits inside an explicit confirm dialog, so the keyboard path is still two deliberate steps.
 *
 * Progress is published as --hold (0 → 1) on the element and driven by rAF, so it keeps
 * working under prefers-reduced-motion, where CSS transitions are collapsed to a single frame.
 * That matters here: the fill is not decoration, it is the only signal that holding is doing
 * anything.
 */
export function useHoldToConfirm({
  onConfirm,
  duration = 700,
  disabled = false,
}: {
  onConfirm: () => void
  duration?: number
  disabled?: boolean
}) {
  const ref = useRef<HTMLButtonElement | null>(null)
  const frame = useRef<number | null>(null)
  const startedAt = useRef<number>(0)
  const progress = useRef<number>(0)
  const fired = useRef(false)
  const [state, setState] = useState<HoldState>('idle')

  const paint = useCallback((value: number) => {
    progress.current = value
    ref.current?.style.setProperty('--hold', String(value))
  }, [])

  const stop = useCallback(() => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [])

  /* Releasing early is not a failure state, so it rewinds rather than snapping back to zero. */
  const release = useCallback(() => {
    stop()
    if (fired.current) return
    setState('idle')

    const from = progress.current
    if (from <= 0) return
    const rewindMs = Math.max(120, from * duration * 0.45)
    const t0 = performance.now()

    const rewind = (now: number) => {
      const k = Math.min(1, (now - t0) / rewindMs)
      paint(from * (1 - k))
      if (k < 1) frame.current = requestAnimationFrame(rewind)
      else frame.current = null
    }
    frame.current = requestAnimationFrame(rewind)
  }, [duration, paint, stop])

  const begin = useCallback(() => {
    if (disabled || fired.current) return
    stop()
    setState('holding')
    startedAt.current = performance.now()

    const tick = (now: number) => {
      const k = Math.min(1, (now - startedAt.current) / duration)
      paint(k)
      if (k >= 1) {
        fired.current = true
        frame.current = null
        setState('done')
        onConfirm()
        return
      }
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }, [disabled, duration, onConfirm, paint, stop])

  // Every frame and listener is torn down on unmount — the panel this lives in unmounts often.
  useEffect(() => stop, [stop])

  const holdProps = {
    ref,
    'data-hold': state,
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      // Primary button only, and claim the pointer so dragging off still releases cleanly.
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture?.(e.pointerId)
      begin()
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
    /*
     * Keyboard and assistive activation. A click event with no pointer behind it (detail 0 —
     * Enter, Space, a screen reader, voice control) fires immediately; a real click is ignored
     * because the pointer handlers above already own that path.
     */
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.detail !== 0 || disabled || fired.current) return
      fired.current = true
      paint(1)
      setState('done')
      onConfirm()
    },
  }

  return { holdProps, state }
}

/* ------------------------------------------------------------------ */
/* Magnetic button                                                     */
/* ------------------------------------------------------------------ */

/**
 * A button that leans very slightly toward an approaching cursor.
 *
 * Deliberately small — `strength` is a fraction of the distance from centre and the result is
 * clamped, so the control never travels far enough to move out from under the pointer heading
 * for it. A magnetic button that outruns the cursor is a worse target than a stationary one.
 *
 * It only engages for a fine pointer that has not asked for reduced motion: on touch there is
 * no hover to respond to, and the effect would only ever fire as a jump at the moment of
 * contact. Listening happens on the element, not the window, and only the CSS variables change,
 * so pointer movement never triggers layout.
 */
export function useMagnetic<T extends HTMLElement>({
  strength = 0.18,
  max = 6,
  enabled = true,
}: { strength?: number; max?: number; enabled?: boolean } = {}) {
  const ref = useRef<T | null>(null)
  const reduced = usePrefersReducedMotion()

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled || reduced) return
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return

    let frame: number | null = null
    let pending: { x: number; y: number } | null = null

    const apply = () => {
      frame = null
      if (!pending) return
      el.style.setProperty('--mx', `${pending.x.toFixed(2)}px`)
      el.style.setProperty('--my', `${pending.y.toFixed(2)}px`)
    }

    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const dx = e.clientX - (r.left + r.width / 2)
      const dy = e.clientY - (r.top + r.height / 2)
      pending = {
        x: Math.max(-max, Math.min(max, dx * strength)),
        y: Math.max(-max, Math.min(max, dy * strength)),
      }
      // One write per frame at most, however fast the pointer reports.
      if (frame === null) frame = requestAnimationFrame(apply)
    }

    const onLeave = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame)
        frame = null
      }
      pending = null
      // Cleared rather than animated here: CSS springs it home from wherever it was.
      el.style.removeProperty('--mx')
      el.style.removeProperty('--my')
    }

    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('pointerdown', onLeave)
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('pointerdown', onLeave)
      if (frame !== null) cancelAnimationFrame(frame)
      el.style.removeProperty('--mx')
      el.style.removeProperty('--my')
    }
  }, [enabled, max, reduced, strength])

  return ref
}

/* ------------------------------------------------------------------ */
/* Gliding selection pill                                              */
/* ------------------------------------------------------------------ */

/**
 * Measures the checked option in a radio group and publishes its position and width as
 * --pill-x and --pill-w on the container, so a single pill can glide between options instead of
 * each option painting its own background on and off.
 *
 * Re-measures on change and on resize, because the options wrap at narrow widths — a pill that
 * remembers where an option was before it moved to the next line is worse than no pill. If
 * nothing is checked the container is marked so CSS can hide the pill rather than park it at
 * zero width in the corner.
 */
export function useGlidingPill<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = useRef<T | null>(null)

  const measure = useCallback(() => {
    const root = ref.current
    if (!root) return
    const checked = root.querySelector<HTMLInputElement>('input:checked')
    const label = checked?.closest('label')
    if (!label) {
      root.dataset.pill = 'none'
      return
    }
    const r = label.getBoundingClientRect()
    const base = root.getBoundingClientRect()
    root.dataset.pill = 'on'
    root.style.setProperty('--pill-x', `${(r.left - base.left).toFixed(2)}px`)
    root.style.setProperty('--pill-y', `${(r.top - base.top).toFixed(2)}px`)
    root.style.setProperty('--pill-w', `${r.width.toFixed(2)}px`)
    root.style.setProperty('--pill-h', `${r.height.toFixed(2)}px`)
  }, [])

  useEffect(() => {
    const root = ref.current
    if (!root) return

    measure()
    const onChange = () => measure()
    root.addEventListener('change', onChange)

    // Fonts land after first paint and change label widths; so does wrapping.
    const ro = new ResizeObserver(measure)
    ro.observe(root)

    return () => {
      root.removeEventListener('change', onChange)
      ro.disconnect()
    }
  }, [measure])

  // The ref itself, not an object wrapping it: reading `x.ref` in JSX counts as touching a ref
  // during render, which React 19 flags — and rightly, since it hides the ref from the compiler.
  return ref
}
