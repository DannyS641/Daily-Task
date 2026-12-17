import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient, getUser } from '@/lib/supabase/server'

/**
 * Forget a browser's push endpoint.
 *
 * RLS scopes the delete to the caller's own rows, so passing someone else's endpoint deletes
 * nothing. The response is the same either way — it reports that the caller now has no such
 * endpoint registered, not whether one existed.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bodySchema = z.object({ endpoint: z.string().min(1).max(2000) })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Expected JSON.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Missing endpoint.' }, { status: 400 })

  const supabase = await createClient()
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', parsed.data.endpoint)

  if (error) return NextResponse.json({ error: 'Could not remove this device.' }, { status: 500 })

  return NextResponse.json({ ok: true })
}
