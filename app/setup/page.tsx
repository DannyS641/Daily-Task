import type { Metadata } from 'next'
import { missingClientEnv } from '@/lib/env'

export const metadata: Metadata = { title: 'Setup' }
export const dynamic = 'force-dynamic'

/**
 * First-run page.
 *
 * Shown instead of a stack trace when the app has not been pointed at a Supabase project yet.
 * The variable names are fixed strings from the schema, not user input, so nothing here is
 * echoing anything attacker-controlled.
 */
export default function SetupPage() {
  const serverMissing = [
    ['SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY],
    ['VAPID_PRIVATE_KEY', process.env.VAPID_PRIVATE_KEY],
    ['VAPID_SUBJECT', process.env.VAPID_SUBJECT],
    ['CRON_SECRET', process.env.CRON_SECRET],
  ].filter(([, v]) => !v).map(([k]) => k as string)

  return (
    <main className="band">
      <div className="wrap prose">
        <h1>Finish setting up Daily tasks</h1>
        <p className="sub">
          The app needs a Supabase project before it can sign anyone in. This page is showing
          because required environment variables are missing.
        </p>

        <h2>1. Create your environment file</h2>
        <pre>
          <code>cp .env.example .env.local</code>
        </pre>

        <h2>2. Required, and still missing</h2>
        {missingClientEnv.length === 0 ? (
          <p className="mute">All required public variables are set.</p>
        ) : (
          <ul>
            {missingClientEnv.map((m) => (
              <li key={m.key}>
                <code>{m.key}</code> — {m.problem}
              </li>
            ))}
          </ul>
        )}
        <p className="mute">
          Both come from your Supabase dashboard, under Project Settings → API.
        </p>

        <h2>3. Also unset</h2>
        {serverMissing.length === 0 ? (
          <p className="mute">All optional server variables are set.</p>
        ) : (
          <ul>
            {serverMissing.map((k) => (
              <li key={k}>
                <code>{k}</code>
              </li>
            ))}
          </ul>
        )}
        <p className="mute">
          The app runs without these. <code>SUPABASE_SERVICE_ROLE_KEY</code> and the{' '}
          <code>VAPID_*</code> pair are needed before push reminders can be delivered;{' '}
          <code>CRON_SECRET</code> protects the scheduler endpoint. Generate the VAPID pair with{' '}
          <code>npm run keys:vapid</code>.
        </p>

        <h2>4. Apply the database schema</h2>
        <p>
          Run <code>supabase/migrations/0001_init.sql</code> against your project — paste it into
          the Supabase SQL editor, or use <code>supabase db push</code> with the CLI. It creates
          the tables and the row-level security policies that keep accounts apart.
        </p>

        <h2>5. Restart</h2>
        <p className="mute">
          Next.js reads environment variables at startup, so stop <code>npm run dev</code> and
          start it again after editing <code>.env.local</code>.
        </p>
      </div>
    </main>
  )
}
