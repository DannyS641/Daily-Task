-- One task, several reminders.
--
-- `remind_minutes smallint` could hold one lead, so every task had to choose between warning
-- early enough to be useful and warning close enough to be actionable. A task now carries a list
-- — by default 30 and 10 minutes before — and each lead is delivered independently.
--
-- Safe to run on a populated database: the existing single value is carried into the new array,
-- and existing delivery records are attributed to the lead that produced them.

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- tasks.remind_minutes -> tasks.remind_leads
-- ---------------------------------------------------------------------------

alter table public.tasks
  add column if not exists remind_leads smallint[] not null default '{}';

-- Carry existing settings over. NULL meant "no reminder", which is the empty array.
--
-- Wrapped in a guard so the file can be re-run. The UPDATE reads remind_minutes and the DROP
-- below removes it, so on a second run this statement would fail on a column that is already
-- gone — and a migration you cannot run twice is one you cannot safely run after a partial
-- failure, which is exactly when you most need to.
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'tasks' and column_name = 'remind_minutes'
  ) then
    update public.tasks
       set remind_leads = array[remind_minutes]::smallint[]
     where remind_minutes is not null
       and remind_leads = '{}';
  end if;
end $$;

-- The old constraints referenced the column being dropped, so they go first.
alter table public.tasks drop constraint if exists tasks_reminder_needs_time;
alter table public.tasks drop column if exists remind_minutes;

alter table public.tasks drop constraint if exists tasks_remind_leads_known;
alter table public.tasks
  add constraint tasks_remind_leads_known
  check (remind_leads <@ array[0, 5, 10, 15, 30, 60]::smallint[]);

-- A cap, so one task cannot be turned into a notification storm.
alter table public.tasks drop constraint if exists tasks_remind_leads_bounded;
alter table public.tasks
  add constraint tasks_remind_leads_bounded
  check (array_length(remind_leads, 1) is null or array_length(remind_leads, 1) <= 4);

-- ---------------------------------------------------------------------------
-- No duplicate leads
-- ---------------------------------------------------------------------------
-- Duplicates would deliver the same reminder twice and then collide on the delivery key.
--
-- This has to go through a function. Postgres rejects a subquery in a CHECK constraint outright
-- ("ERROR: 0A000: cannot use subquery in check constraint"), because a constraint must be
-- decidable from the row alone — and it cannot tell that `unnest()` of this row's own column is
-- not a lookup into other rows. Inside an IMMUTABLE function the same expression is fine: the
-- immutability marker is the promise the planner wanted.

create or replace function public.leads_are_distinct(leads smallint[])
returns boolean
language sql
immutable
parallel safe
-- Pinned so the function cannot be captured by a search_path a caller controls.
set search_path = pg_catalog
as $$
  select leads is null
      or cardinality(leads) = (select count(distinct l) from unnest(leads) as l);
$$;

alter table public.tasks drop constraint if exists tasks_remind_leads_distinct;
alter table public.tasks
  add constraint tasks_remind_leads_distinct
  check (public.leads_are_distinct(remind_leads));

-- A reminder with no start time can never fire; refuse to store the dangling setting.
alter table public.tasks drop constraint if exists tasks_reminder_needs_time;
alter table public.tasks
  add constraint tasks_reminder_needs_time
  check (remind_leads = '{}' or start_time is not null);

-- The scheduler only ever looks at tasks that can produce a reminder.
drop index if exists public.tasks_remindable_idx;
create index if not exists tasks_remindable_idx on public.tasks (user_id, start_time)
  where remind_leads <> '{}';

-- ---------------------------------------------------------------------------
-- reminder_deliveries: identity gains the lead
-- ---------------------------------------------------------------------------
-- (task, day) identified one firing. With several leads per task it identifies several, so the
-- first one delivered would have suppressed the rest. The lead is part of the occurrence now:
-- T-30 and T-10 are different reminders about the same task on the same day.

alter table public.reminder_deliveries
  add column if not exists lead_minutes smallint;

-- Existing rows were produced by whatever single lead the task carried at the time. Attributing
-- them to the task's longest current lead is the conservative choice: it suppresses a repeat of
-- the earliest reminder rather than letting one re-fire.
update public.reminder_deliveries d
   set lead_minutes = coalesce(
         (select max(l) from public.tasks t, unnest(t.remind_leads) as l where t.id = d.task_id),
         0
       )
 where d.lead_minutes is null;

alter table public.reminder_deliveries alter column lead_minutes set not null;

alter table public.reminder_deliveries drop constraint if exists reminder_deliveries_pkey;
alter table public.reminder_deliveries
  add primary key (task_id, occurs_on, lead_minutes);

-- ---------------------------------------------------------------------------
-- The reschedule trigger
-- ---------------------------------------------------------------------------
-- Two changes. It compares the new column, and it runs as SECURITY DEFINER.
--
-- The second one was a silent bug: the trigger deletes from reminder_deliveries, a table on
-- which `authenticated` has no DELETE grant and no policy. Running with the caller's privileges
-- meant the delete matched zero rows every time, so moving a task to a later time left the
-- "already delivered" record in place and the rescheduled reminder never fired. Nothing reported
-- an error, because deleting zero rows is not an error.

create or replace function public.reset_reminder_on_reschedule()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.start_time is distinct from old.start_time
     or new.remind_leads is distinct from old.remind_leads
     or new.start_date is distinct from old.start_date
     or new.repeat is distinct from old.repeat
     or new.end_date is distinct from old.end_date
  then
    delete from public.reminder_deliveries
      where task_id = new.id and occurs_on >= current_date;
  end if;
  return new;
end;
$$;

revoke all on function public.reset_reminder_on_reschedule() from public, anon, authenticated;

drop trigger if exists tasks_reset_reminder on public.tasks;
create trigger tasks_reset_reminder
  after update on public.tasks
  for each row execute function public.reset_reminder_on_reschedule();

-- ---------------------------------------------------------------------------
-- profiles.locale
-- ---------------------------------------------------------------------------
-- Only length-constrained before, and user-writable through the profiles update policy. It is
-- read by the scheduler and passed to Intl, where a malformed value throws — so one account
-- could stop reminders for every account processed after it. The application validates it too;
-- this is the backstop that makes the bad value unstorable in the first place.

alter table public.profiles drop constraint if exists profiles_locale_shape;

-- Clear anything already stored that the new rule would reject. ADD CONSTRAINT validates every
-- existing row, so without this the migration fails on whatever is already in the table — and
-- the whole point of the constraint is that such a value might be there.
update public.profiles
   set locale = null
 where locale is not null
   and locale !~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{2,8})*$';

alter table public.profiles
  add constraint profiles_locale_shape
  check (
    locale is null
    or locale ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{2,8})*$'
  );

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- A stock Supabase project grants `authenticated` broad default privileges, so the grant block
-- in 0001 described an intent it did not enforce — it revoked from `anon` only. Revoking first
-- makes the matrix below the actual privilege set.

revoke all on public.profiles, public.tasks, public.task_completions,
               public.push_subscriptions, public.reminder_deliveries
  from anon, authenticated;

grant select, update                 on public.profiles            to authenticated;
grant select, insert, update, delete on public.tasks               to authenticated;
-- No UPDATE on completions: a row's existence *is* the fact. Nothing to update.
grant select, insert, delete         on public.task_completions    to authenticated;
grant insert, delete                 on public.push_subscriptions  to authenticated;
grant select                         on public.reminder_deliveries to authenticated;
