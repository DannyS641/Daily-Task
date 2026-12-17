'use client'

import { SOUND_RECIPES, type ReminderSound } from '@/lib/domain/settings'

/**
 * Reminder tones, synthesised rather than shipped.
 *
 * Three short tones is a handful of oscillators; as files it would be three assets to download,
 * cache, version and get wrong on a flaky connection. Web Audio is in every browser this app
 * supports.
 *
 * What this does NOT do is change the sound of a push notification. Those are drawn by the
 * operating system, and the web has no API to set their sound — see the note in
 * lib/domain/settings.ts. This plays only when the app is open and a reminder comes due in the
 * page, which is exactly what the setting says it does.
 */

let ctx: AudioContext | null = null

/**
 * One context, created on the first real user gesture.
 *
 * Browsers refuse to start an AudioContext without one, and creating it eagerly at import time
 * produces a suspended context plus a console warning on every page load. Created lazily, the
 * first call that matters is always inside a click.
 */
function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
    }
    // Autoplay policy suspends it when the tab loses focus; resume is a no-op when running.
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    // Audio is a nicety. A browser that refuses it must not take the reminder with it.
    return null
  }
}

/**
 * Plays one tone. Never throws, never rejects: a reminder that cannot make a sound is still a
 * reminder, and the visible toast is the part that matters.
 */
export function playReminderSound(sound: ReminderSound): void {
  if (sound === 'none') return

  const recipe = SOUND_RECIPES[sound]
  if (!recipe) return

  const audio = getContext()
  if (!audio) return

  try {
    const now = audio.currentTime
    // One gain node for the whole tone keeps the peak predictable however many partials ring
    // together — summing three oscillators at full gain clips.
    const master = audio.createGain()
    master.gain.value = 0.18
    master.connect(audio.destination)

    for (const [freq, delay, length] of recipe) {
      const osc = audio.createOscillator()
      const env = audio.createGain()

      // Triangle rather than sine: a little more presence without the harshness of a square.
      osc.type = 'triangle'
      osc.frequency.value = freq

      const start = now + delay
      /*
       * A short attack and an exponential decay. The ramp never reaches zero because
       * exponentialRampToValueAtTime is undefined at 0 — it stops just under audibility and the
       * node is then stopped outright.
       */
      env.gain.setValueAtTime(0.0001, start)
      env.gain.exponentialRampToValueAtTime(1, start + 0.012)
      env.gain.exponentialRampToValueAtTime(0.0001, start + length)

      osc.connect(env)
      env.connect(master)
      osc.start(start)
      osc.stop(start + length + 0.02)

      // Let each oscillator release itself; nothing accumulates between reminders.
      osc.onended = () => {
        osc.disconnect()
        env.disconnect()
      }
    }

    // Tear the master down once the longest partial has finished.
    const tail = Math.max(...recipe.map(([, delay, length]) => delay + length)) + 0.1
    window.setTimeout(() => master.disconnect(), tail * 1000 + 50)
  } catch {
    /* Silence is an acceptable outcome here. */
  }
}

/** Releases the shared context. Called when the page is going away. */
export function closeSound(): void {
  try {
    void ctx?.close()
  } catch {
    /* no-op */
  }
  ctx = null
}
