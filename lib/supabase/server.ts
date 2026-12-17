import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import type { Database } from './types'
import { clientEnv, serverEnv } from '@/lib/env'

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 *
 * A new client per request, never a module-level singleton: the client carries the caller's
 * session, and sharing one across requests on a server that handles many users concurrently is
 * how one user ends up reading another's data.
 */
export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient<Database>(clientEnv.NEXT_PUBLIC_SUPABASE_URL, clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Server Components cannot set cookies. That is expected and harmless here: proxy.ts
          // refreshes the session on every request, so the refreshed cookie is already on its way
          // to the browser by the time a Server Component reads it.
        }
      },
    },
  })
}

/**
 * The signed-in user, verified against the auth server.
 *
 * Deliberately `getUser()` and not `getSession()`. `getSession()` returns whatever is in the
 * cookie without checking it, so on the server it is attacker-controlled input — a forged cookie
 * yields a forged session object. `getUser()` validates the token with Supabase. Anything that
 * decides what data to return must use this.
 */
export async function getUser() {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null
  return data.user
}

/**
 * Service-role client. Bypasses row-level security completely.
 *
 * Only the reminder scheduler may use this, because it has to read across all users to find what
 * is due. It takes no cookies and carries no session, so there is no way for a caller's identity
 * to influence it — which also means every query it runs must filter by user_id explicitly.
 */
export function createAdminClient() {
  const { SUPABASE_SERVICE_ROLE_KEY } = serverEnv()

  return createServerClient<Database>(clientEnv.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    cookies: {
      getAll: () => [],
      setAll: () => {},
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}
