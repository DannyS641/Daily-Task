import { z } from 'zod'

/**
 * Environment validation.
 *
 * Configuration is checked once, at the edge of the process, so a missing key fails immediately
 * with a message naming it — rather than surfacing later as an opaque 401 from Supabase or a
 * silent no-op in the push scheduler. The audit's recurring theme in v1 was failures that were
 * swallowed and reported to the user as success; this is the same mistake one layer down, so it
 * gets the same treatment.
 *
 * NEXT_PUBLIC_* values are read as literal property accesses because Next.js inlines them at
 * build time by textual substitution. Reading them dynamically would yield undefined in the
 * browser bundle.
 */

const url = z.string().url()
const nonEmpty = z.string().min(1)

/* ------------------------------------------------------------------ */
/* Client — safe to ship to the browser                                */
/* ------------------------------------------------------------------ */

const clientSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: url,
  // The anon/publishable key is designed to be public. It grants nothing on its own: every table
  // has RLS enabled and no policy grants anything to the `anon` role.
  NEXT_PUBLIC_SUPABASE_ANON_KEY: nonEmpty,
  // The VAPID public key is, by design, handed to the browser to create a push subscription.
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().optional(),
  NEXT_PUBLIC_SITE_URL: url.optional(),
  // Which OAuth providers are actually registered in Supabase. There is no API to ask, and a
  // button that leads to "provider is not enabled" is worse than no button, so it is declared.
  NEXT_PUBLIC_AUTH_PROVIDERS: z.string().optional(),
})

/*
 * Read leniently rather than throwing at import time.
 *
 * These modules are imported by proxy.ts, which runs on every request. Throwing here on a
 * fresh checkout turns the whole site into a 500 with a stack trace, and the one thing a person
 * in that situation needs is a page telling them which variables are missing. So configuration
 * problems are reported as data, and /setup renders them.
 */
const RAW = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '',
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL ?? '',
  NEXT_PUBLIC_AUTH_PROVIDERS: process.env.NEXT_PUBLIC_AUTH_PROVIDERS ?? '',
}

const clientParse = clientSchema.safeParse({
  ...RAW,
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: RAW.NEXT_PUBLIC_VAPID_PUBLIC_KEY || undefined,
  NEXT_PUBLIC_SITE_URL: RAW.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_AUTH_PROVIDERS: RAW.NEXT_PUBLIC_AUTH_PROVIDERS || undefined,
})

/** Which required public variables are missing or malformed. Empty when the app is configured. */
export const missingClientEnv: Array<{ key: string; problem: string }> = clientParse.success
  ? []
  : clientParse.error.issues.map((i) => ({
      key: String(i.path[0] ?? '(unknown)'),
      problem: i.message,
    }))

export const isConfigured = missingClientEnv.length === 0

export const clientEnv = RAW

/* ------------------------------------------------------------------ */
/* Server — must never reach the browser                               */
/* ------------------------------------------------------------------ */

const serverSchema = z.object({
  // Bypasses row-level security entirely. Used by exactly one code path: the reminder scheduler,
  // which must read across all users to find what is due. Never imported into a client component.
  SUPABASE_SERVICE_ROLE_KEY: nonEmpty,
  VAPID_PRIVATE_KEY: z.string().optional(),
  // Web Push requires a contact so a push service can reach the operator about a misbehaving app.
  VAPID_SUBJECT: z.string().refine((v) => v.startsWith('mailto:') || v.startsWith('https://'), {
    message: 'must be a mailto: or https: URL',
  }).optional(),
  // Shared secret the scheduler endpoint checks, so that /api/cron/reminders is not an open
  // trigger anyone can hammer.
  CRON_SECRET: z.string().min(16, 'use at least 16 characters').optional(),
})

let cachedServerEnv: z.infer<typeof serverSchema> | null = null

/**
 * Lazily validated so that importing a shared module from a client component does not blow up on
 * server-only keys that are legitimately absent in the browser.
 */
export function serverEnv() {
  if (typeof window !== 'undefined') {
    throw new Error('serverEnv() was called in the browser. This would leak server credentials.')
  }
  if (cachedServerEnv) return cachedServerEnv

  const parsed = serverSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT,
    CRON_SECRET: process.env.CRON_SECRET,
  })

  if (!parsed.success) {
    throw new Error(
      'Missing or invalid server environment variables:\n' +
        parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'),
    )
  }
  cachedServerEnv = parsed.data
  return cachedServerEnv
}

/** Whether Web Push is fully configured. The UI uses this to avoid offering what cannot work. */
export function isPushConfigured(): boolean {
  if (typeof window !== 'undefined') return Boolean(clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
  const e = serverEnv()
  return Boolean(clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY && e.VAPID_SUBJECT)
}

/**
 * Which OAuth buttons to show. Defaults to none: a fresh Supabase project has no provider
 * configured, so showing both by default would mean every new deployment ships two buttons that
 * fail. Opt in by listing them, e.g. NEXT_PUBLIC_AUTH_PROVIDERS=azure,google
 */
export function enabledProviders(): { google: boolean; azure: boolean } {
  const list = (clientEnv.NEXT_PUBLIC_AUTH_PROVIDERS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return { google: list.includes('google'), azure: list.includes('azure') }
}

/** Absolute origin, needed for OAuth redirect URLs. */
export function siteUrl(): string {
  if (clientEnv.NEXT_PUBLIC_SITE_URL) return clientEnv.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '')
  // Vercel sets this for preview deployments, where the URL is not known at build time.
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return 'http://localhost:3000'
}
