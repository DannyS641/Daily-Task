/*
 * Service worker — Web Push only.
 *
 * Deliberately not a caching layer. An offline shell for an app whose entire value is "what is
 * true right now" mostly means serving a stale day, and a cache that outlives a sign-out is a way
 * to show one person's tasks to the next. So this worker does exactly one job: receive pushes and
 * open the right day when one is tapped.
 *
 * Everything in a push payload arrived over the network. It is rendered as notification text, so
 * it is treated as untrusted: coerced to strings and length-capped, never interpreted.
 */

const DEFAULT_TITLE = 'Daily tasks'
const TITLE_MAX = 120
const BODY_MAX = 300

/** Coerce anything to a bounded display string. */
function text(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (!trimmed) return fallback
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}\u2026` : trimmed
}

/**
 * Only same-origin paths may be opened. A push payload must never steer the browser elsewhere.
 *
 * Deliberately a duplicate of lib/domain/url.ts rather than an import: a service worker is a
 * standalone script served from /sw.js and cannot pull from the application bundle. The rules are
 * kept identical on purpose, and lib/domain/url.ts carries the reasoning and the tests.
 *
 * Two holes this closes over the previous version:
 *   - a control character ("/\t/evil.example") passed the prefix test, and the browser then
 *     stripped it and resolved the rest off-origin;
 *   - "/.//evil.example" parses with a same-origin origin but a pathname of "//evil.example",
 *     which is protocol-relative again the moment it is handed back out.
 */
function safePath(value) {
  if (typeof value !== 'string' || value === '') return '/'
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/'
  if (!value.startsWith('/')) return '/'
  if (value.startsWith('//') || value.startsWith('/\\')) return '/'
  try {
    const url = new URL(value, self.location.origin)
    if (url.origin !== self.location.origin) return '/'
    const result = url.pathname + url.search + url.hash
    if (!result.startsWith('/') || result.startsWith('//') || result.startsWith('/\\')) return '/'
    return result
  } catch {
    return '/'
  }
}

self.addEventListener('install', () => {
  // Take over immediately; there is no cache to migrate, so there is nothing to wait for.
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json()
    } catch {
      payload = { body: event.data.text() }
    }
  }

  const title = text(payload.title, TITLE_MAX, DEFAULT_TITLE)
  const body = text(payload.body, BODY_MAX)
  const url = safePath(payload.url)

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      // A stable tag collapses a re-send of the same occurrence instead of stacking duplicates.
      tag: text(payload.tag, 200, 'daily-tasks'),
      renotify: false,
      icon: '/icons/icon.svg',
      badge: '/icons/badge.svg',
      timestamp: typeof payload.at === 'number' ? payload.at : undefined,
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = safePath(event.notification.data && event.notification.data.url)

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        // Reuse an open tab rather than piling up a new one per reminder.
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus()
          if ('navigate' in client) await client.navigate(target)
          return
        }
      }
      await self.clients.openWindow(target)
    })(),
  )
})

/*
 * Push services rotate subscriptions on their own schedule. Without this the endpoint stored on
 * the server goes stale and reminders stop arriving with no error anywhere the user can see.
 */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription || (await self.registration.pushManager.getSubscription())
      const key = (event.oldSubscription && event.oldSubscription.options.applicationServerKey) ||
        (old && old.options.applicationServerKey)
      if (!key) return

      const fresh = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      })

      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          subscription: fresh.toJSON(),
          replaces: old ? old.endpoint : null,
        }),
      })
    })(),
  )
})
