-- Optional: run the reminder scheduler from Postgres instead of Vercel Cron.
--
-- Why this file exists: Vercel's Hobby plan only permits once-a-day cron schedules, and a daily
-- reminder check is not a reminder service. Supabase's pg_cron runs on the database, at any
-- interval, on every plan. Pick ONE of the two — running both is harmless (the delivery record's
-- primary key makes a double-fire impossible) but it doubles the requests for nothing.
--
-- Before running this, set two values so the secret is not written into the job definition in
-- plain text, where anyone with `select` on cron.job could read it:
--
--   select vault.create_secret('https://your-app.vercel.app', 'daily_tasks_site_url');
--   select vault.create_secret('<the same value as CRON_SECRET>', 'daily_tasks_cron_secret');

create extension if not exists pg_cron  with schema pg_catalog;
create extension if not exists pg_net   with schema extensions;

-- Only the database owner needs to see these.
revoke all on schema cron from public;

create or replace function public.trigger_reminder_scheduler()
returns void
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  base   text;
  secret text;
begin
  select decrypted_secret into base   from vault.decrypted_secrets where name = 'daily_tasks_site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'daily_tasks_cron_secret';

  if base is null or secret is null then
    raise warning 'reminder scheduler not configured: missing vault secrets';
    return;
  end if;

  -- Fire and forget. pg_net queues the request; the response lands in net._http_response, which
  -- is where to look when reminders stop arriving.
  perform extensions.http_post(
    url     := base || '/api/cron/reminders',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || secret
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

revoke all on function public.trigger_reminder_scheduler() from public, anon, authenticated;

-- Every five minutes. The scheduler's own lookback window is fifteen minutes, so a missed run
-- is caught up by the next two rather than lost.
select cron.unschedule('daily-tasks-reminders')
  where exists (select 1 from cron.job where jobname = 'daily-tasks-reminders');

select cron.schedule(
  'daily-tasks-reminders',
  '*/5 * * * *',
  $$select public.trigger_reminder_scheduler()$$
);
