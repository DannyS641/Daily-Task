# Daily tasks

A day planner: timed tasks, repeat rules, per-day completion history, and push reminders that
arrive whether or not the tab is open.

Next.js 16 (App Router) · Supabase (Postgres + Auth) · Web Push · deployed on Vercel.

This is a rewrite of a single-file HTML/JS prototype. The prototype was audited first; the report
is in [`docs/VAPT-REPORT.md`](docs/VAPT-REPORT.md), and the findings marked **CARRIES** there are
the reason several things in this codebase look more careful than the feature list suggests.

---

## Quick start

```bash
npm install
cp .env.example .env.local     # then fill it in — see below
npm run dev
```

Open <http://localhost:3000>. Until Supabase is configured you will land on **/setup**, which
lists exactly which variables are still missing. That page is the intended first-run experience;
it is not an error state.

---

## 1. Create the Supabase project

1. Create a project at <https://supabase.com/dashboard>.
2. **Project Settings → API**, and copy into `.env.local`:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / publishable key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

The anon key is safe in the browser. It grants nothing on its own: every table has row-level
security enabled *and forced*, and no policy grants anything to the `anon` role.

The service role key is not safe anywhere except server environment variables. It bypasses RLS
completely. Exactly one code path uses it — the reminder scheduler, which has to read across all
users to find what is due. Never prefix it with `NEXT_PUBLIC_`.

## 2. Apply the schema

Run the migrations in order — [`0001_init.sql`](supabase/migrations/0001_init.sql) then
[`0003_multiple_reminders.sql`](supabase/migrations/0003_multiple_reminders.sql) — by pasting
them into the Supabase SQL editor, or with the CLI:

```bash
supabase link --project-ref <your-ref>
supabase db push
```

`0001` creates `profiles`, `tasks`, `task_completions`, `push_subscriptions` and
`reminder_deliveries`, the two enums, the check constraints, the triggers, and the RLS policies.
`0003` turns the single reminder per task into a list, adds the lead to the delivery key, and
tightens two things `0001` got wrong (see below). Both are idempotent — running them twice is
harmless, and `0003` carries existing data across rather than dropping it.

`0002` is optional and separate; it is the `pg_cron` scheduler, covered under §4.

Two things in there worth knowing about:

- **A new user's profile row is created by a trigger** (`handle_new_user` on `auth.users`), not by
  the app. If you sign up before running the migration, that user has no profile row and will show
  as `UTC`; delete the user and sign up again.
- **Rescheduling a task deletes its future reminder records** (`reset_reminder_on_reschedule`), so
  moving a task to a later time re-arms the reminder instead of being treated as already sent.

## 3. Authentication

**Supabase → Authentication → URL Configuration**

| Field | Local | Production |
|---|---|---|
| Site URL | `http://localhost:3000` | `https://your-app.vercel.app` |
| Redirect URLs | `http://localhost:3000/auth/callback`, `http://localhost:3000/auth/confirm` | the same two paths on your domain |

### Email and password

Works out of the box. Under **Authentication → Providers → Email**, leave *Confirm email* on.

**One template change is required.** After signing up, the app sends people to `/confirm-email`
to type a 6-digit code. Supabase decides between sending a code and sending a link purely by what
the template contains, so the default template — which has only a link — leaves that page with
nothing to type.

Go to **Authentication → Emails → Confirm signup** and make sure `{{ .Token }}` appears in the
body. Keeping `{{ .ConfirmationURL }}` as well is worth doing: it gives people both routes, and
the link still works because `/auth/confirm` is still wired up.

```html
<h2>Confirm your email</h2>
<p>Your code is:</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:700">{{ .Token }}</p>
<p>Or <a href="{{ .ConfirmationURL }}">confirm in the browser</a>. Expires in an hour.</p>
```

Without `{{ .Token }}` the code box has no code to accept, and people will be stuck on that page.

### Google

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create
   credentials → OAuth client ID → Web application**.
2. Authorised redirect URI: `https://<your-ref>.supabase.co/auth/v1/callback`
   (Supabase's callback, not yours — Supabase forwards to `/auth/callback` afterwards.)
3. Paste the client ID and secret into **Supabase → Authentication → Providers → Google**.

### Microsoft (Entra ID)

1. [Entra admin centre](https://entra.microsoft.com) → **App registrations → New registration**.
2. Redirect URI, type *Web*: `https://<your-ref>.supabase.co/auth/v1/callback`
3. **Certificates & secrets → New client secret**. Copy the *Value*, not the Secret ID.
4. **API permissions**: `openid`, `profile`, `email`, `User.Read` — then *Grant admin consent*.
5. In **Supabase → Authentication → Providers → Azure**, paste the Application (client) ID, the
   secret, and the Azure Tenant URL
   (`https://login.microsoftonline.com/<tenant-id>` — use `common` for any Microsoft account).

### Then declare which buttons to show

```dotenv
NEXT_PUBLIC_AUTH_PROVIDERS=azure,google
```

There is no API to ask Supabase which providers are enabled, and a button that leads to
"provider is not enabled" is worse than no button. Leave the variable empty for email and
password only. Anyone without a Google or Microsoft account can always create an email and
password account instead — the three routes are equal, not a hierarchy.

### SSO (SAML) — optional

`/sso` calls `signInWithSSO` with the domain part of the address. It works only if an identity
provider is registered for that domain via the Supabase CLI, which requires a Pro plan. Without
one, the page tells the user to use another method rather than failing silently.

## 4. Push reminders

```bash
npm run keys:vapid
```

Put the public key in `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the private key in `VAPID_PRIVATE_KEY`, and
a real monitored contact in `VAPID_SUBJECT` (`mailto:…` or `https://…`). A push service uses that
address to reach the operator about a misbehaving app — it is part of the protocol, not a
formality.

Keep the same pair for the life of the deployment. Changing it invalidates every existing
subscription and every user has to turn reminders on again.

Then generate a scheduler secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

into `CRON_SECRET`. Without it `/api/cron/reminders` returns 503 rather than running unprotected.

Reminders are opt-in per browser. The toggle is in the header, and it appears only when
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` is set. Permission is requested from a real click, never on page
load — browsers penalise the latter and the user has no way back from a denial.

**A task can have several reminders**, and a new one gets two by default: 30 minutes before and
10 minutes before. Thirty minutes is enough warning to decide to wrap up what you are doing; ten
is enough to actually move. Each lead is delivered independently — the T-10 push arrives even if
the T-30 one failed — and ticking the task off in between cancels the rest. Up to four per task,
chosen from 0, 5, 10, 15, 30 and 60 minutes.

### Running the scheduler

The endpoint is idempotent: the delivery record is written *before* the push is sent, and its
primary key is `(task_id, occurs_on, lead_minutes)`, so two overlapping runs cannot both send
the same reminder — and the T-30 record does not suppress the T-10 one. Its lookback window is 15 minutes, so a missed run is caught up by the next one.

**Option A — Vercel Cron.** [`vercel.json`](vercel.json) already declares `*/5 * * * *`. Vercel
sends `Authorization: Bearer $CRON_SECRET` automatically as long as the environment variable is
named exactly `CRON_SECRET`.

> Vercel's **Hobby plan only allows daily schedules**, and a once-a-day reminder check is not a
> reminder service. On Hobby, either upgrade to Pro or use option B.

**Option B — Supabase `pg_cron`.** Run
[`supabase/migrations/0002_pg_cron_reminders.sql`](supabase/migrations/0002_pg_cron_reminders.sql).
It drives the same endpoint from the database on any plan. Store the secret in Supabase Vault
first, as the file explains, so it is not sitting in plain text in `cron.job`.

Pick one. Running both is harmless — the primary key makes a double-send impossible — but it
doubles the requests for nothing.

To test it by hand:

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/reminders
```

## 5. Deploy

```bash
vercel
```

Add every variable from `.env.example` in **Project Settings → Environment Variables**. Set
`NEXT_PUBLIC_SITE_URL` to the production origin and add that origin's `/auth/callback` and
`/auth/confirm` to Supabase's redirect URL list.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest — the date and task-rule suites |
| `npm run verify` | Typecheck then tests |
| `npm run lint` | ESLint |
| `npm run keys:vapid` | Generate a VAPID key pair |
| `npm run scan` | The custom SAST pass used during the audit |
| `npm run legacy:serve` | Serve the v1 prototype in `src/` with hardened headers |

---

## How it is put together

```
app/
  (auth)/           sign-in, create-account, reset-password, update-password, sso
  auth/             OAuth callback, email confirmation, error page
  api/push/         subscribe, unsubscribe
  api/cron/         the reminder scheduler
  setup/            first-run page, shown when configuration is missing
  page.tsx          the day view (server component)
components/         client components — forms, day view, reminder toggle
lib/domain/         pure logic: civil dates, task rules, reminder timing. No I/O, fully tested.
lib/actions/        server actions — auth and task mutations
lib/supabase/       per-request server client, browser client, admin client, generated types
proxy.ts            session refresh + per-request nonce CSP  (Next 16's `middleware` successor)
supabase/           the SQL
tests/              Vitest suites over lib/domain
```

A few decisions that are easier to understand stated than inferred:

**All date arithmetic is on civil dates, not `Date` offsets.** `lib/domain/date.ts` implements
Howard Hinnant's `days_from_civil` / `civil_from_days`. "Tomorrow" is `day number + 1`, which is
correct across every DST transition; `new Date(+86400000)` is not. A reminder is an absolute
instant computed from the user's IANA zone, which lives on their profile row — the server runs in
UTC and cannot otherwise know whether someone's 09:15 has arrived.

**Completions are rows, not an array on the task.** The prototype kept a `done[]` array and
truncated it to the last 60 entries on every write, so a daily task permanently lost its history
past two months. `task_completions` has one row per `(task, day)`.

**A reminder's identity is `(task, day)`.** Not `(task, time, lead)` — the prototype used the
latter, so editing a task's time minted a new key and re-fired a reminder the user had already
dismissed.

**Validation is membership in a frozen `Set`.** The prototype checked categories by indexing a
plain object, so a stored value of `"constructor"` resolved through `Object.prototype` and passed.
The database enforces the same values independently as Postgres enums.

**A row the model does not understand is dropped, not repaired.** `taskFromRow` returns `null`
rather than coercing. The prototype coerced bad fields to defaults and wrote the result straight
back, so one malformed value silently rewrote the user's data.

**Tenant isolation is in Postgres, not in the application.** Every table is `enable row level
security` *and* `force row level security`, so an application bug that forgets a `WHERE` clause
cannot become a data leak. The server always identifies the user with `getUser()`, never
`getSession()` — the latter returns the cookie's contents without validating them, which on the
server is attacker-controlled input.

### The CSP, honestly

`proxy.ts` issues a per-request nonce and a policy with `'strict-dynamic'`, so scripts need no
host allowlist and no `'unsafe-inline'`.

**Styles still carry `'unsafe-inline'`.** Next.js injects un-nonced `<style>` elements, and the
progress bar sets an inline `width`. This is a real, acknowledged weakening: CSS injection can
exfiltrate rendered text through attribute selectors. It is the remaining gap in the policy and
it is recorded here rather than buried.

---

## Testing

```bash
npm run verify
```

The suites cover `lib/domain` — the date arithmetic and the task/repeat/reminder rules — because
that is where the prototype's defects actually lived. They are pure functions with no I/O, so the
tests are fast and deterministic. The UI and the Supabase integration are not covered by
automated tests yet; that is the honest state of it.

---

## License

UNLICENSED — private project.
