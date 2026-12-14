-- The DEMO database after a live backup is loaded into it (demo.sh seed). Idempotent: safe to run again
-- (demo.sh logins re-runs it with demo-logins.sql). Only ever run on eternity-demo-db (demo.sh pipes it there).
\set ON_ERROR_STOP on
begin;

-- 1. The marker. Present only in the demo database (never in a migration), and the one thing the one-click demo sign-in
--    (src/app/sandbox) checks besides its build flag: a live database has no such function, so the sign-in refuses there.
create schema if not exists sandbox;
revoke all on schema sandbox from public;
create table if not exists sandbox.marker (
  one boolean primary key default true check (one),
  seeded_at timestamptz not null default now(),
  source_backup text
);
insert into sandbox.marker (one, seeded_at, source_backup) values (true, now(), :'backup')
on conflict (one) do update set seeded_at = excluded.seeded_at, source_backup = excluded.source_backup;
create or replace function public.eternity_sandbox_marker() returns text
  language sql stable security definer set search_path = '' as
$$ select 'eternity-sandbox:' || coalesce((select source_backup from sandbox.marker where one), '') $$;
revoke all on function public.eternity_sandbox_marker() from public, anon, authenticated;
grant execute on function public.eternity_sandbox_marker() to service_role;

-- 2. Live's sessions are not carried over (nobody is signed in to the demo until they sign in here).
delete from auth.refresh_tokens;
delete from auth.sessions;
delete from auth.flow_state;
delete from auth.one_time_tokens;

-- 3. Scheduled jobs: off, except in-database sweeps that keep the demo behaving like live (expiring unpaid orders, desk SLAs,
--    the link relay's in-database fallback, live-signal and trip clean-up). The database has no internet, so even a job that
--    tried to call out could not; the notification, digest and webhook jobs stay off all the same.
select cron.alter_job(jobid, active := false) from cron.job where active;
select cron.alter_job(jobid, active := true) from cron.job where jobname in (
  'payment-orders-expire', 'fin-pay-orders-expire', 'alum-payments-expire',
  'desk-sweep', 'desk-grievance-sweep', 'desk-task-sweep',
  'relay-watchdog', 'live-purge',
  'plc-drive-deadlines', 'plc-test-finish', 'plc-signup-cleanup',
  'transport-close-stale', 'transport-alert-expire');

-- 4. Every institution here is a test institution: the built-in test gateway (no real money) may be added and switched on for
--    fee payments, as on live's test institutions; new ones made in the demo console are test institutions too.
update public.school set is_sample = true where not coalesce(is_sample, false);
alter table public.school alter column is_sample set default true;

-- 5. No message can leave: every outbound credential is already absent from vault (demo.sh keeps only HR's encryption keys);
--    the queues are emptied so nothing copied from live is pending.
update comms.notification_outbox set processed_at = coalesce(processed_at, now()) where processed_at is null;

-- 6. The one-click demo sign-in list (src/app/sandbox): one login per role, picked from the QA group by demo-logins.sql.
create table if not exists sandbox.demo_login (
  sort int not null,
  role text not null,
  label text not null,
  email text not null,
  host text not null,          -- where the button lands: "console", "finance", "<slug>" (the -sbx suffix is added by the app)
  path text not null default '/',
  primary key (sort)
);
create or replace function public.eternity_sandbox_logins() returns jsonb
  language sql stable security definer set search_path = '' as
$$ select coalesce(jsonb_agg(jsonb_build_object('role', role, 'label', label, 'email', email, 'host', host, 'path', path) order by sort), '[]'::jsonb)
   from sandbox.demo_login where exists (select 1 from sandbox.marker) $$;
revoke all on function public.eternity_sandbox_logins() from public, anon, authenticated;
grant execute on function public.eternity_sandbox_logins() to service_role;

-- 7. The investor demo's floating switcher (https://demo.campustwin.org, eternity-plans/investor-demo.md): one row per
--    edition x product x role, filled by demo-switch.sql. The default row is where demo.campustwin.org signs a visitor in.
create table if not exists sandbox.demo_switch (
  edition text not null check (edition in ('university', 'college', 'school')),
  product text not null check (product in ('campustwin', 'finance', 'hr', 'alumni', 'placement')),
  role_key text not null,
  label text not null,
  note text not null default '',
  email text not null,
  host text not null,          -- as demo_login.host: "finance", "hrms", "<slug>" (the app adds "-sbx")
  path text not null default '/',
  sort int not null,
  is_default boolean not null default false,
  primary key (edition, product, role_key)
);
create or replace function public.eternity_demo_switch() returns jsonb
  language sql stable security definer set search_path = '' as
$$ select coalesce(jsonb_agg(jsonb_build_object('edition', edition, 'product', product, 'role', role_key, 'label', label, 'note', note,
          'email', email, 'host', host, 'path', path, 'default', is_default) order by edition, product, sort), '[]'::jsonb)
   from sandbox.demo_switch where exists (select 1 from sandbox.marker) $$;
revoke all on function public.eternity_demo_switch() from public, anon, authenticated;
grant execute on function public.eternity_demo_switch() to service_role;

commit;
