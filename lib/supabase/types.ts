/**
 * Database types, mirroring supabase/migrations/0001_init.sql.
 *
 * Hand-written rather than generated so the project has no dependency on the Supabase CLI being
 * installed to typecheck. Regenerate against a live project at any time with:
 *
 *   npx supabase gen types typescript --project-id <ref> > lib/supabase/types.ts
 *
 * If you change the migration, change this too — `npm run typecheck` will not catch the drift,
 * because it has no way to see the real database.
 */

export type TaskCategory = 'work' | 'personal' | 'health' | 'errand'
export type TaskRepeat = 'once' | 'daily' | 'weekdays'

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          display_name: string | null
          time_zone: string
          locale: string | null
          // Added by migration 0004. Both are NOT NULL with a default, so a row always has them
          // — but only once that migration has run, which is why settingsFromRow still reads
          // them defensively rather than trusting the type.
          theme: string
          reminder_sound: string
          onboarded_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          display_name?: string | null
          time_zone?: string
          locale?: string | null
          theme?: string
          reminder_sound?: string
          onboarded_at?: string | null
        }
        Update: {
          display_name?: string | null
          time_zone?: string
          locale?: string | null
          theme?: string
          reminder_sound?: string
          onboarded_at?: string | null
        }
        Relationships: []
      }
      tasks: {
        Row: {
          id: string
          user_id: string
          title: string
          details: string
          start_time: string | null
          category: TaskCategory
          remind_leads: number[]
          repeat: TaskRepeat
          start_date: string
          end_date: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          title: string
          details?: string
          start_time?: string | null
          category?: TaskCategory
          remind_leads?: number[]
          repeat?: TaskRepeat
          start_date: string
          end_date?: string | null
        }
        Update: {
          title?: string
          details?: string
          start_time?: string | null
          category?: TaskCategory
          remind_leads?: number[]
          repeat?: TaskRepeat
          start_date?: string
          end_date?: string | null
        }
        Relationships: []
      }
      task_completions: {
        Row: {
          task_id: string
          user_id: string
          done_on: string
          completed_at: string
        }
        Insert: {
          task_id: string
          user_id: string
          done_on: string
        }
        Update: never
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          id: string
          user_id: string
          endpoint: string
          p256dh: string
          auth: string
          user_agent: string | null
          created_at: string
          last_used_at: string | null
          failure_count: number
        }
        Insert: {
          user_id: string
          endpoint: string
          p256dh: string
          auth: string
          user_agent?: string | null
        }
        Update: {
          last_used_at?: string | null
          failure_count?: number
        }
        Relationships: []
      }
      reminder_deliveries: {
        Row: {
          task_id: string
          user_id: string
          occurs_on: string
          lead_minutes: number
          delivered_at: string
          channel: 'push' | 'in-app'
        }
        Insert: {
          task_id: string
          user_id: string
          occurs_on: string
          lead_minutes: number
          channel?: 'push' | 'in-app'
        }
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      task_category: TaskCategory
      task_repeat: TaskRepeat
    }
    CompositeTypes: Record<string, never>
  }
}

export type TaskRow = Database['public']['Tables']['tasks']['Row']
export type TaskInsert = Database['public']['Tables']['tasks']['Insert']
export type TaskUpdate = Database['public']['Tables']['tasks']['Update']
export type ProfileRow = Database['public']['Tables']['profiles']['Row']
export type CompletionRow = Database['public']['Tables']['task_completions']['Row']
export type PushSubscriptionRow = Database['public']['Tables']['push_subscriptions']['Row']
