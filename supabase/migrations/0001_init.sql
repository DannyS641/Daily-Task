-- Daily tasks — initial schema
--
-- Security model, stated once so it is not re-derived later:
-- Every row in this schema belongs to exactly one auth.users row. Isolation is enforced by
-- row-level security in Postgres, NOT by the application remembering to add a WHERE clause.
-- v1 scoped data by building a collection path client-side ('data/users/' + uid); the browser was
-- the only thing keeping tenants apart. Here the database refuses to return or accept another
-- user's row even if the application asks it to, so an application bug cannot become a data leak.
--
-- Every table: RLS enabled, FORCE RLS (so it applies to the table owner too), and no policy that
-- grants anything to `anon`.

set check_function_bodies = off;

create extension if not exists "pgcrypto"; -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
-- These exist as real database types rather than free text so that an invalid value is rejected
-- at the storage layer. v1 validated categories by indexing a JavaScript object literal, which
-- let inherited keys such as 'constructor' pass as valid.

do $$ begin
  create type public.task_category as enum ('work', 'personal', 'health', 'errand');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.task_repeat as enum ('once', 'daily', 'weekdays');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 120),
  -- The single source of truth for "what day is it for this user". The scheduler runs in UTC and
  -- needs this to decide whether someone's 09:15 has arrived.
  time_zone   text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  locale      text check (locale is null or char_length(locale) <= 35),
  onboarded_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on column public.profiles.time_zone is
  'IANA zone name. Validated in the application against Intl; Postgres cannot check it portably.';

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 120),
  details        text not null default '' check (char_length(details) <= 2000),
  -- Wall-clock start in the owner's time zone. NULL means an untimed task.
  start_time     time without time zone,
  category       public.task_category not null default 'work',
  -- Minutes of lead time. NULL means no reminder.
  remind_minutes smallint check (remind_minutes in (0, 5, 10, 15, 30, 60)),
  repeat         public.task_repeat not null default 'once',
  start_date     date not null,
  -- Lets a repeating task stop without destroying its history. v1 had no way to end a repeat
  -- except deleting the task and every completion with it.
  end_date       date,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- A reminder with no time can never fire; refuse to store the dangling setting.
  constraint tasks_reminder_needs_time
    check (remind_minutes is null or start_time is not null),
  constraint tasks_end_after_start
    check (end_date is null or end_date >= start_date),
  -- A one-off task occupies a single day, so an end date would be meaningless or contradictory.
  constraint tasks_once_has_no_end
    check (repeat <> 'once' or end_date is null)
);

create index if not exists tasks_user_start_idx on public.tasks (user_id, start_date);
-- Partial index for the scheduler, which only ever looks at tasks that can produce a reminder.
create index if not exists tasks_remindable_idx on public.tasks (user_id, start_time)
  where remind_minutes is not null;

-- ---------------------------------------------------------------------------
-- task_completions
-- ---------------------------------------------------------------------------
-- One row per (task, day) actually ticked off.
--
-- v1 kept this as an array on the task and truncated it with .slice(-60) on every write, so a
-- daily task silently and permanently lost its history past sixty entries — and because the cap
-- was applied on write but not on read, each render was O(tasks x completions). Rows instead:
-- nothing is lost, and "is this done today" is an index lookup.
create table if not exists public.task_completions (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  done_on      date not null,
  completed_at timestamptz not null default now(),
  primary key (task_id, done_on)
);

create index if not exists task_completions_user_day_idx
  on public.task_completions (user_id, done_on);

-- ---------------------------------------------------------------------------
-- push_subscriptions
-- ---------------------------------------------------------------------------
-- Web Push endpoints. One user may have several (phone, laptop, work machine).
-- The endpoint is a capability URL: anyone holding it can push to that browser. It is therefore
-- never exposed to the client after storage, and is readable only by its owner and the service
-- role the scheduler runs as.
create table if not exists public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text check (user_agent is null or char_length(user_agent) <= 400),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  -- Consecutive delivery failures. The scheduler prunes a subscription once the push service
  -- reports it gone (404/410), so dead endpoints do not accumulate forever.
  failure_count integer not null default 0
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- reminder_deliveries
-- ---------------------------------------------------------------------------
-- The idempotency record: "this task's reminder for this day has been sent".
--
-- Identity is the occurrence (task, day) and nothing else. v1 keyed its in-browser equivalent on
-- id|time|remind, so editing a task's time re-fired a reminder the user had already dismissed.
-- Rescheduling is handled by deleting the row explicitly (see reset_reminder_on_reschedule).
create table if not exists public.reminder_deliveries (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  occurs_on    date not null,
  delivered_at timestamptz not null default now(),
  channel      text not null default 'push' check (channel in ('push', 'in-app')),
  primary key (task_id, occurs_on)
);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tasks_touch_updated_at on public.tasks;
create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- A profile row for every new auth user, so the application never has to cope with its absence.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      split_part(coalesce(new.email, ''), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Changing when a task fires clears its delivery record for days not yet past, so the reminder is
-- sent again at the new time. Days already behind us are left alone, so editing an old task does
-- not resurrect historical reminders.
create or replace function public.reset_reminder_on_reschedule()
returns trigger
language plpgsql
as $$
begin
  if new.start_time is distinct from old.start_time
     or new.remind_minutes is distinct from old.remind_minutes
     or new.repeat is distinct from old.repeat
     or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date then
    delete from public.reminder_deliveries
      where task_id = new.id and occurs_on >= current_date;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_reset_reminder on public.tasks;
create trigger tasks_reset_reminder
  after update on public.tasks
  for each row execute function public.reset_reminder_on_reschedule();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles            enable row level security;
alter table public.tasks               enable row level security;
alter table public.task_completions    enable row level security;
alter table public.push_subscriptions  enable row level security;
alter table public.reminder_deliveries enable row level security;

alter table public.profiles            force row level security;
alter table public.tasks               force row level security;
alter table public.task_completions    force row level security;
alter table public.push_subscriptions  force row level security;
alter table public.reminder_deliveries force row level security;

-- profiles: a user sees and edits only their own. No insert policy — the signup trigger creates
-- the row, and nothing else should.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- tasks. The WITH CHECK on insert and update is what stops a client writing a row owned by
-- somebody else: the user_id it supplies must be its own.
drop policy if exists tasks_select_own on public.tasks;
create policy tasks_select_own on public.tasks
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists tasks_insert_own on public.tasks;
create policy tasks_insert_own on public.tasks
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists tasks_update_own on public.tasks;
create policy tasks_update_own on public.tasks
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists tasks_delete_own on public.tasks;
create policy tasks_delete_own on public.tasks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- task_completions. Two conditions, not one: the row must be yours AND it must point at a task
-- that is also yours. Checking only user_id would let a client record a completion against
-- someone else's task id under its own user_id.
drop policy if exists completions_select_own on public.task_completions;
create policy completions_select_own on public.task_completions
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists completions_insert_own on public.task_completions;
create policy completions_insert_own on public.task_completions
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = (select auth.uid())
    )
  );

drop policy if exists completions_delete_own on public.task_completions;
create policy completions_delete_own on public.task_completions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- push_subscriptions. A user may register and remove their own endpoints. They cannot read them
-- back: there is no reason for the browser to enumerate push endpoints, and they are credentials.
drop policy if exists push_insert_own on public.push_subscriptions;
create policy push_insert_own on public.push_subscriptions
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists push_delete_own on public.push_subscriptions;
create policy push_delete_own on public.push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- reminder_deliveries: written by the scheduler (service role, which bypasses RLS). The client
-- may read its own so the in-app reminder does not duplicate one already delivered by push.
drop policy if exists deliveries_select_own on public.reminder_deliveries;
create policy deliveries_select_own on public.reminder_deliveries
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- RLS filters rows; grants decide which tables are reachable at all. `anon` gets nothing: every
-- page that touches data requires a session.

revoke all on public.profiles, public.tasks, public.task_completions,
               public.push_subscriptions, public.reminder_deliveries
  from anon;

grant select, update            on public.profiles            to authenticated;
grant select, insert, update, delete on public.tasks          to authenticated;
grant select, insert, delete    on public.task_completions    to authenticated;
grant insert, delete            on public.push_subscriptions  to authenticated;
grant select                    on public.reminder_deliveries to authenticated;
