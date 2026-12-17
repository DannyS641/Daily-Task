-- Profile settings, and a floor under task dates.
--
-- Three things:
--   1. profiles gains the settings the account screen writes: theme and reminder sound.
--   2. A task can no longer be created in the past — enforced here, not only in the app.
--   3. An index that makes the history view's month queries cheap.
--
-- Safe to run on a populated database, and safe to run twice.

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- profiles: settings
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists theme text not null default 'system';

alter table public.profiles drop constraint if exists profiles_theme_known;
alter table public.profiles
  add constraint profiles_theme_known check (theme in ('system', 'light', 'dark'));

-- The sound played for an in-app reminder. 'none' is silence, and is a real choice rather than
-- an absence — see the note in lib/domain/settings.ts about what the web can and cannot do with
-- notification sounds.
alter table public.profiles
  add column if not exists reminder_sound text not null default 'chime';

alter table public.profiles drop constraint if exists profiles_reminder_sound_known;
alter table public.profiles
  add constraint profiles_reminder_sound_known
  check (reminder_sound in ('none', 'chime', 'ping', 'marimba'));

-- ---------------------------------------------------------------------------
-- No new tasks in the past
-- ---------------------------------------------------------------------------
-- This cannot be a CHECK constraint, for two reasons that are worth stating because the obvious
-- fix looks like it should work:
--
--   * A CHECK expression must be IMMUTABLE, and "is this date in the past" depends on now().
--     Postgres rejects current_date inside a CHECK outright.
--   * "The past" is not a property of the row. It depends on the owner's time zone, which lives
--     on another table — and a constraint cannot read one.
--
-- So it is a BEFORE INSERT trigger instead, which may do both. It fires on INSERT only: an
-- existing task stays editable, including one whose date has since gone by, because refusing to
-- let somebody fix a typo on yesterday's task would be a different and worse rule.
--
-- The app checks this too, and the app's check is the one that produces a readable message.
-- This is the backstop for everything that does not come through the app.

create or replace function public.tasks_reject_past_start()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  zone text;
  today_there date;
begin
  select p.time_zone into zone from public.profiles p where p.id = new.user_id;
  -- No profile row yet (the handle_new_user trigger has not run, or the row was removed):
  -- fall back to UTC rather than letting the insert through unchecked.
  if zone is null then
    zone := 'UTC';
  end if;

  begin
    today_there := (now() at time zone zone)::date;
  exception when others then
    -- An unrecognised zone name must not take the table down with it.
    today_there := (now() at time zone 'UTC')::date;
  end;

  if new.start_date < today_there then
    raise exception 'start_date % is before today (%) in time zone %',
      new.start_date, today_there, zone
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.tasks_reject_past_start() from public, anon, authenticated;

drop trigger if exists tasks_no_past_start on public.tasks;
create trigger tasks_no_past_start
  before insert on public.tasks
  for each row execute function public.tasks_reject_past_start();

-- ---------------------------------------------------------------------------
-- History
-- ---------------------------------------------------------------------------
-- The history screen asks two range questions per month.
--
-- "What was completed in this window" is already covered: 0001 created
-- task_completions (user_id, done_on), and Postgres scans that backwards just as cheaply as
-- forwards, so the descending variant this migration originally added would have bought
-- nothing — and `create index if not exists` would have silently done nothing anyway, because
-- the name was already taken.
--
-- "Which tasks could have occurred in this window" is not covered. tasks_user_start_idx stops
-- at start_date, so a repeating task's end_date was a filter applied after the fact.
create index if not exists tasks_user_range_idx
  on public.tasks (user_id, start_date, end_date);
