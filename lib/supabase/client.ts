'use client'

import { createBrowserClient } from '@supabase/ssr'
import { clientEnv } from '@/lib/env'
import type { Database } from './types'

/**
 * Supabase client for the browser.
 *
 * One instance for the tab, unlike the server client: in the browser there is only ever one user,
 * and a fresh client per call would mean several independent auth listeners and token refreshes
 * racing each other.
 */
let browserClient: ReturnType<typeof createBrowserClient<Database>> | undefined

export function createClient() {
  browserClient ??= createBrowserClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  )
  return browserClient
}
