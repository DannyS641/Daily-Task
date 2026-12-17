import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient, getUser } from '@/lib/supabase/server'
import { clientEnv } from '@/lib/env'

/**
 * Register a browser's push endpoint against the signed-in account.
 *
 * The endpoint is a capability URL: anyone who holds it can send a notification to that browser.
 * So it is write-only from the client's point of view — there is no GET here and no SELECT grant
 * on the table, because nothing in the UI needs to read endpoints back. The browser already knows
 * its own subscription; it asks `pushManager.getSubscription()`, not the server.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Reject anything that is not an https URL. A push endpoint is always https. */
const httpsUrl = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => {
      try {
        return new URL(v).protocol === 'https:'
      } catch {
        return false
      }
    }, 'must be an https URL')

const bodySchema = z.object({
  subscription: z.object({
    endpoint: httpsUrl(2000),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({
      // Base64url of an uncompressed P-256 point (65 bytes -> 87 chars) and a 16-byte salt.
      p256dh: z.string().min(1).max(200),
      auth: z.string().min(1).max(100),
    }),
  }),
  /** Endpoint being rotated out by `pushsubscriptionchange`, if any. */
  replaces: z.string().max(2000).nullable().optional(),
})

export async function POST(request: Request) {
  if (!clientEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
    return NextResponse.json({ error: 'Push is not configured on this deployment.' }, { status: 503 })
  }

  const user = await getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Expected JSON.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That subscription did not look valid.' }, { status: 400 })
  }

  const { subscription, replaces } = parsed.data
  const supabase = await createClient()

  // The user agent is stored only so a person can tell their devices apart when revoking one.
  // Truncated to the column's limit rather than rejected: a long UA is not an error.
  const userAgent = (request.headers.get('user-agent') ?? '').slice(0, 400) || null

  /*
   * Delete-then-insert rather than upsert. The table grants the client INSERT and DELETE only —
   * no UPDATE — so there is no path by which a client can mutate a row it cannot see. The DELETE
   * is filtered by RLS to the caller's own rows, so if this endpoint somehow belonged to another
   * account the delete is a no-op and the insert fails below, which is the correct outcome.
   */
  const toDrop = [subscription.endpoint]
  if (replaces && replaces !== subscription.endpoint) toDrop.push(replaces)
  await supabase.from('push_subscriptions').delete().in('endpoint', toDrop)

  const { error } = await supabase.from('push_subscriptions').insert({
    user_id: user.id,
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    user_agent: userAgent,
  })

  if (error) {
    // 23505 = unique violation: the endpoint is registered to a different account. Report it
    // without confirming which, since that would turn this route into an existence oracle.
    const status = error.code === '23505' ? 409 : 500
    return NextResponse.json({ error: 'Could not register this device.' }, { status })
  }

  return NextResponse.json({ ok: true })
}
