-- Eternity HR, phase 7: reports, notifications, help.
--
--   * Reports: one entry point, hr.report(org, key, filters, export). The role rules live in
--     hr._rpt_allowed(); every report is set-based and reads only the organisation's own rows.
--     Pay reports (payroll cost, statutory) are for payroll, the HR Head and accounts; the account
--     owner sees payroll cost as totals and groups of three or more people only (smaller groups
--     are folded so they cannot be found by subtraction). A download is logged to the access log
--     inside the function that builds the file.
--   * Home dashboard for HR roles: one function, counts only, no salary figures.
--   * Notifications: hr.notification (in-app, per person), hr.notification_pref (per person and
--     kind), hr.notify_setting (organisation: delivery provider, off until one is chosen),
--     hr.outbox (email and WhatsApp messages waiting to go). Raised by AFTER triggers on leave,
--     attendance-fix and comp-off requests, payroll approval and interview panels, and by one
--     nightly job for expiring documents and probation. The triggers can never fail the write
--     that raised them.
--   * Who to contact (HR and payroll people) for every employee.
--
-- Notification and outbox rows carry no audit trigger (one access-log row per message would
-- swamp the log, and payroll approval raises one per employee); the organisation setting does.
-- Nothing here replaces another phase's function. Idempotent.

begin;

-- ============================================================ 1. small helpers
create or replace function hr._cols(variadic p text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', split_part(x, ':', 1), 'kind', coalesce(nullif(split_part(x, ':', 2), ''), 'text')) order by o), '[]'::jsonb)
  from unnest(p) with ordinality t(x, o)
$$;

-- One CSV cell, always quoted; text that a spreadsheet could run as a formula gets a quote in front.
create or replace function hr._rcsv(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then ''
    else '"' || replace(case when left(p, 1) in ('=', '+', '@', '-', E'\t', E'\r') then '''' || p else p end, '"', '""') || '"' end
$$;

-- The people HR works with: HR Heads, HR Executives and the old HR team list.
create or replace function hr._hr_users(p_org uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select g.user_id from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec')
  union
  select t.user_id from hr.team t where t.org_id = p_org
$$;

-- Who decides a request of this employee: the approver and anyone they handed over to today;
-- HR when the employee has no approver with a login. Never the requester.
create or replace function hr._approver_users(p_org uuid, p_employee bigint) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with ap as (select hr.approver_of(p_employee) as a),
  u as (
    select e.user_id from hr.employee e, ap where e.id = ap.a and e.org_id = p_org and e.user_id is not null and e.status <> 'left'
    union
    select e.user_id from hr.approver_delegate d join hr.employee e on e.id = d.delegate_id, ap
     where d.org_id = p_org and d.approver_id = ap.a and hr.today() between d.from_date and d.to_date and e.user_id is not null),
  r as (select user_id from u union select h from hr._hr_users(p_org) h where not exists (select 1 from u))
  select r.user_id from r where r.user_id is distinct from (select e.user_id from hr.employee e where e.id = p_employee)
$$;

-- ============================================================ 2. notifications: tables
create table if not exists hr.notify_setting (
  org_id      uuid primary key references core.organisation(id) on delete cascade,
  provider    text not null default 'off' check (provider in ('off', 'log')),
  email_on    boolean not null default true,
  whatsapp_on boolean not null default false,
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);

create table if not exists hr.notification (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (char_length(kind) between 1 and 40),
  title      text not null check (char_length(title) <= 160),
  body       text check (body is null or char_length(body) <= 400),
  link       text check (link is null or (link like '/%' and link not like '//%' and char_length(link) <= 200)),
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) <= 120),
  in_app     boolean not null default true,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notification_user_unread on hr.notification (user_id, org_id, created_at desc) where read_at is null and in_app;
create index if not exists notification_user_all on hr.notification (user_id, org_id, created_at desc) where in_app;
create index if not exists notification_age on hr.notification (created_at);
create unique index if not exists notification_dedupe on hr.notification (org_id, user_id, dedupe_key) where dedupe_key is not null;

create table if not exists hr.notification_pref (
  org_id   uuid not null references core.organisation(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  kind     text not null check (char_length(kind) between 1 and 40),
  in_app   boolean not null default true,
  email    boolean not null default true,
  whatsapp boolean not null default false,
  primary key (org_id, user_id, kind)
);

create table if not exists hr.outbox (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  notification_id bigint references hr.notification(id) on delete set null,
  user_id         uuid not null references auth.users(id) on delete cascade,
  channel         text not null check (channel in ('email', 'whatsapp')),
  address         text not null check (char_length(address) <= 200),
  subject         text not null check (char_length(subject) <= 200),
  body            text not null check (char_length(body) <= 600),
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  provider        text,
  provider_ref    text,
  attempts        integer not null default 0,
  last_error      text check (last_error is null or char_length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  claimed_at      timestamptz,
  sent_at         timestamptz
);
create index if not exists outbox_org_status on hr.outbox (org_id, status, created_at);

alter table hr.notify_setting     enable row level security;
alter table hr.notification       enable row level security;
alter table hr.notification_pref  enable row level security;
alter table hr.outbox             enable row level security;

drop policy if exists notification_own on hr.notification;
create policy notification_own on hr.notification for select to authenticated
  using (user_id = auth.uid() and org_id in (select hr.my_orgs()));
drop policy if exists notification_pref_own on hr.notification_pref;
create policy notification_pref_own on hr.notification_pref for select to authenticated
  using (user_id = auth.uid() and org_id in (select hr.my_orgs()));
-- notify_setting and outbox: no policy, so they are opened only through the functions below.

select hr.attach_write_guard('hr.notify_setting'), hr.attach_write_guard('hr.notification_pref'), hr.attach_write_guard('hr.outbox');
select hr.attach_audit('hr.notify_setting');

-- ============================================================ 3. notifications: raising them
create or replace function hr.notification_kinds() returns table (kind text, label text, sort integer)
language sql immutable set search_path = '' as $$
  select * from (values
    ('approval_pending'::text,  'Something is waiting for my approval'::text, 1),
    ('leave_decided',           'My leave or attendance request was decided', 2),
    ('payslip_published',       'My payslip is ready', 3),
    ('document_expiring',       'A document is about to expire', 4),
    ('probation_ending',        'A probation period is ending', 5),
    ('interview_scheduled',     'An interview is set up for me', 6)) v(kind, label, sort)
$$;

-- p_items: [{user, kind, title, body, link, key}]. A row is added once per (person, key): raising the
-- same thing again does nothing. Email and WhatsApp messages are queued only when the organisation has
-- switched a provider on, the person wants that channel, and an address is on record. Internal.
create or replace function hr._notify_many(p_org uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_provider text; v_email boolean; v_wa boolean;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then return; end if;
  select s.provider, s.email_on, s.whatsapp_on into v_provider, v_email, v_wa from hr.notify_setting s where s.org_id = p_org;
  v_provider := coalesce(v_provider, 'off'); v_email := coalesce(v_email, true); v_wa := coalesce(v_wa, false);
  with it as (
    select (x ->> 'user')::uuid as u, left(x ->> 'kind', 40) as k, left(x ->> 'title', 160) as t, left(x ->> 'body', 400) as b,
           x ->> 'link' as l, left(x ->> 'key', 120) as dk
    from jsonb_array_elements(p_items) x),
  ins as (
    insert into hr.notification (org_id, user_id, kind, title, body, link, dedupe_key, in_app)
    select p_org, it.u, it.k, it.t, it.b, case when it.l like '/%' and it.l not like '//%' then it.l end, it.dk, coalesce(pf.in_app, true)
    from it left join hr.notification_pref pf on pf.org_id = p_org and pf.user_id = it.u and pf.kind = it.k
    where it.u is not null
    on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null do nothing
    returning id, user_id, kind, title, body)
  insert into hr.outbox (org_id, notification_id, user_id, channel, address, subject, body)
  select p_org, ins.id, ins.user_id, ch.c,
         case ch.c when 'email' then coalesce(emp.email, au.email) else emp.phone end, ins.title, coalesce(ins.body, ins.title)
  from ins
  cross join (values ('email'), ('whatsapp')) ch(c)
  left join hr.notification_pref pf on pf.org_id = p_org and pf.user_id = ins.user_id and pf.kind = ins.kind
  left join lateral (select e.email, e.phone from hr.employee e where e.org_id = p_org and e.user_id = ins.user_id limit 1) emp on true
  left join auth.users au on au.id = ins.user_id
  where v_provider <> 'off'
    and ((ch.c = 'email' and v_email and coalesce(pf.email, true)) or (ch.c = 'whatsapp' and v_wa and coalesce(pf.whatsapp, false)))
    and (case ch.c when 'email' then coalesce(emp.email, au.email) else emp.phone end) is not null;
end $$;

-- Leave, attendance fixes and comp-off: the approver hears of a new request; the employee hears the decision.
create or replace function hr.zz_notify_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); v_emp bigint := (to_jsonb(new) ->> 'employee_id')::bigint; v_name text; v_what text; v_detail text; v_link text;
begin
  begin
    select e.full_name into v_name from hr.employee e where e.id = v_emp;
    if tg_table_name = 'leave_request' then
      v_what := 'Leave request';
      select t.name || ', ' || to_char((j ->> 'from_date')::date, 'DD Mon YYYY')
             || case when (j ->> 'to_date') <> (j ->> 'from_date') then ' to ' || to_char((j ->> 'to_date')::date, 'DD Mon YYYY') else '' end
        into v_detail from hr.leave_type t where t.id = (j ->> 'leave_type_id')::bigint;
      v_link := '/leave';
    elsif tg_table_name = 'regularisation' then
      v_what := 'Attendance fix'; v_detail := 'For ' || to_char((j ->> 'day')::date, 'DD Mon YYYY'); v_link := '/attendance';
    else
      v_what := 'Comp-off request'; v_detail := 'Worked on ' || to_char((j ->> 'worked_on')::date, 'DD Mon YYYY'); v_link := '/leave';
    end if;
    if tg_op = 'INSERT' and (j ->> 'status') = 'pending' then
      perform hr._notify_many((j ->> 'org_id')::uuid, (select coalesce(jsonb_agg(jsonb_build_object('user', u, 'kind', 'approval_pending',
          'title', v_what || ' from ' || coalesce(v_name, 'a colleague'), 'body', v_detail, 'link', '/approvals',
          'key', 'new:' || tg_table_name || ':' || (j ->> 'id'))), '[]'::jsonb) from hr._approver_users((j ->> 'org_id')::uuid, v_emp) u));
    elsif tg_op = 'UPDATE' and (to_jsonb(old) ->> 'status') = 'pending' and (j ->> 'status') in ('approved', 'rejected') then
      perform hr._notify_many((j ->> 'org_id')::uuid, (select coalesce(jsonb_agg(jsonb_build_object('user', e.user_id, 'kind', 'leave_decided',
          'title', v_what || ' ' || (j ->> 'status'), 'body', v_detail, 'link', v_link,
          'key', 'decided:' || tg_table_name || ':' || (j ->> 'id') || ':' || (j ->> 'status'))), '[]'::jsonb)
        from hr.employee e where e.id = v_emp and e.user_id is not null));
    end if;
  exception when others then null;
  end;
  return null;
end $$;

drop trigger if exists zz_notify_request on hr.leave_request;
create trigger zz_notify_request after insert or update of status on hr.leave_request for each row execute function hr.zz_notify_request();
drop trigger if exists zz_notify_request on hr.regularisation;
create trigger zz_notify_request after insert or update of status on hr.regularisation for each row execute function hr.zz_notify_request();
drop trigger if exists zz_notify_request on hr.comp_off;
create trigger zz_notify_request after insert or update of status on hr.comp_off for each row execute function hr.zz_notify_request();

-- Payroll approved: everyone with a payslip in the run, one set-based insert. No amounts in the text.
create or replace function hr.zz_notify_payroll() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'approved' and old.status is distinct from 'approved' then
      perform hr._notify_many(new.org_id, (select coalesce(jsonb_agg(jsonb_build_object('user', e.user_id, 'kind', 'payslip_published',
          'title', 'Your payslip for ' || to_char(new.month, 'Mon YYYY') || ' is ready', 'link', '/payslips',
          'key', 'payslip:' || new.id)), '[]'::jsonb)
        from hr.payslip p join hr.employee e on e.id = p.employee_id where p.run_id = new.id and e.user_id is not null));
    end if;
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists zz_notify_payroll on hr.payroll_run;
create trigger zz_notify_payroll after update of status on hr.payroll_run for each row execute function hr.zz_notify_payroll();

-- A panel member is told about an interview. The candidate's name is not in the text.
create or replace function hr.zz_notify_interview() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform hr._notify_many(new.org_id, (select coalesce(jsonb_agg(jsonb_build_object('user', e.user_id, 'kind', 'interview_scheduled',
        'title', 'Interview: ' || coalesce(i.round_name, initcap(replace(i.kind, '_', ' '))),
        'body', 'On ' || to_char(i.scheduled_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || coalesce(' at ' || i.venue, ''),
        'link', '/interviews', 'key', 'interview:' || i.id || ':' || new.employee_id)), '[]'::jsonb)
      from hr.interview i, hr.employee e
      where i.id = new.interview_id and i.org_id = new.org_id and e.id = new.employee_id and e.user_id is not null));
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists zz_notify_interview on hr.interview_panel;
create trigger zz_notify_interview after insert on hr.interview_panel for each row execute function hr.zz_notify_interview();

-- Nightly: documents expiring within 30 days (again within 7), probation ending within 14 days, and
-- housekeeping. Organisations that are read-only are skipped. Running it twice adds nothing.
create or replace function hr.notify_scan() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; today date := hr.today(); n integer := 0; c0 integer; c1 integer;
begin
  for o in select distinct s.org_id from core.subscription s where s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due') loop
    if not hr.writable(o.org_id) then continue; end if;
    begin
      select count(*) into c0 from hr.notification where org_id = o.org_id;
      perform hr._notify_many(o.org_id, (
        select coalesce(jsonb_agg(jsonb_build_object('user', r.u, 'kind', 'document_expiring',
          'title', 'Document expiring: ' || d.full_name || ', ' || d.label,
          'body', 'Expires on ' || to_char(d.expires_on, 'DD Mon YYYY'),
          'link', case when r.u = d.user_id then '/profile' else '/employees/' || d.employee_id end,
          'key', 'doc:' || d.id || ':' || d.expires_on || ':' || case when d.expires_on - today <= 7 then '7' else '30' end)), '[]'::jsonb)
        from (select x.id, x.employee_id, x.expires_on, coalesce(x.title, initcap(replace(x.kind, '_', ' '))) as label, e.full_name, e.user_id
              from hr.document x join hr.employee e on e.id = x.employee_id
              where x.org_id = o.org_id and x.expires_on between today and today + 30 and e.status <> 'left') d
        cross join lateral (select d.user_id as u where d.user_id is not null union select h from hr._hr_users(o.org_id) h) r));
      perform hr._notify_many(o.org_id, (
        select coalesce(jsonb_agg(jsonb_build_object('user', r.u, 'kind', 'probation_ending',
          'title', 'Probation ending: ' || e.full_name, 'body', 'Probation ends on ' || to_char(e.probation_end, 'DD Mon YYYY'),
          'link', '/employees/' || e.id, 'key', 'prob:' || e.id || ':' || e.probation_end)), '[]'::jsonb)
        from hr.employee e
        cross join lateral (select h as u from hr._hr_users(o.org_id) h
                            union select m.user_id from hr.employee m where m.id = e.manager_id and m.user_id is not null) r
        where e.org_id = o.org_id and e.status <> 'left' and e.confirmation_date is null
          and e.probation_end between today and today + 14));
      select count(*) into c1 from hr.notification where org_id = o.org_id;
      n := n + (c1 - c0);
    exception when others then null;
    end;
  end loop;
  delete from hr.notification where created_at < now() - interval '180 days';
  delete from hr.outbox where created_at < now() - interval '90 days' and status in ('sent', 'failed');
  return n;
end $$;

-- ============================================================ 4. notifications: using them
create or replace function hr.my_bell(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'unread', (select count(*) from (select 1 from hr.notification n where n.user_id = auth.uid() and n.org_id = p_org and n.in_app and n.read_at is null limit 100) q),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc, n.id desc)
                       from (select * from hr.notification n where n.user_id = auth.uid() and n.org_id = p_org and n.in_app
                             order by n.created_at desc, n.id desc limit 8) n), '[]'::jsonb))
  where auth.uid() is not null
$$;

create or replace function hr.my_notifications(p_org uuid, p_limit integer default 50)
returns table (id bigint, kind text, title text, body text, link text, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, n.title, n.body, n.link, n.created_at, n.read_at
  from hr.notification n
  where n.user_id = auth.uid() and n.org_id = p_org and n.in_app
  order by n.created_at desc, n.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

-- Marks one of the signed-in person's own notifications read and gives back where it points.
create or replace function hr.mark_notification_read(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_link text;
begin
  if auth.uid() is null then return null; end if;
  update hr.notification set read_at = coalesce(read_at, now()) where id = p_id and user_id = auth.uid() returning link into v_link;
  return v_link;
end $$;

create or replace function hr.mark_all_notifications_read(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then return 0; end if;
  update hr.notification set read_at = now() where org_id = p_org and user_id = auth.uid() and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function hr.my_notification_prefs(p_org uuid)
returns table (kind text, label text, in_app boolean, email boolean, whatsapp boolean)
language sql stable security definer set search_path = '' as $$
  select k.kind, k.label, coalesce(p.in_app, true), coalesce(p.email, true), coalesce(p.whatsapp, false)
  from hr.notification_kinds() k
  left join hr.notification_pref p on p.org_id = p_org and p.user_id = auth.uid() and p.kind = k.kind
  where auth.uid() is not null and p_org in (select hr.my_orgs())
  order by k.sort
$$;

-- p_prefs: [{kind, in_app, email, whatsapp}]
create or replace function hr.save_notification_prefs(p_org uuid, p_prefs jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_org not in (select hr.my_orgs()) then raise exception 'You cannot change these settings'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'array' then raise exception 'Nothing to save'; end if;
  insert into hr.notification_pref (org_id, user_id, kind, in_app, email, whatsapp)
  select p_org, auth.uid(), k.kind, coalesce((x ->> 'in_app')::boolean, true), coalesce((x ->> 'email')::boolean, true), coalesce((x ->> 'whatsapp')::boolean, false)
  from jsonb_array_elements(p_prefs) x join hr.notification_kinds() k on k.kind = x ->> 'kind'
  on conflict (org_id, user_id, kind) do update set in_app = excluded.in_app, email = excluded.email, whatsapp = excluded.whatsapp;
end $$;

-- ============================================================ 5. delivery: the provider switch and the outbox
create or replace function hr._can_deliver(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'owner'), false)
$$;

create or replace function hr.notify_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s hr.notify_setting;
begin
  if auth.uid() is null or not hr._can_deliver(p_org) then raise exception 'You cannot open delivery settings'; end if;
  select * into s from hr.notify_setting where org_id = p_org;
  return jsonb_build_object('provider', coalesce(s.provider, 'off'), 'email_on', coalesce(s.email_on, true), 'whatsapp_on', coalesce(s.whatsapp_on, false));
end $$;

create or replace function hr.notify_save(p_org uuid, p_provider text, p_email boolean, p_whatsapp boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._can_deliver(p_org) then raise exception 'You cannot change delivery settings'; end if;
  if p_provider not in ('off', 'log') then raise exception 'Choose a delivery provider from the list'; end if;
  insert into hr.notify_setting (org_id, provider, email_on, whatsapp_on, updated_by, updated_at)
  values (p_org, p_provider, coalesce(p_email, true), coalesce(p_whatsapp, false), auth.uid(), now())
  on conflict (org_id) do update set provider = excluded.provider, email_on = excluded.email_on, whatsapp_on = excluded.whatsapp_on,
    updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Takes the next queued messages for sending (they become "sending"). A batch that was taken and never
-- finished for 15 minutes goes back to the queue.
create or replace function hr.outbox_claim(p_org uuid, p_limit integer default 50)
returns table (id bigint, channel text, address text, subject text, body text, provider text)
language plpgsql security definer set search_path = '' as $$
declare v_provider text;
begin
  if auth.uid() is null or not hr._can_deliver(p_org) then raise exception 'You cannot send messages'; end if;
  select s.provider into v_provider from hr.notify_setting s where s.org_id = p_org;
  if coalesce(v_provider, 'off') = 'off' then raise exception 'Message delivery is switched off'; end if;
  update hr.outbox o set status = 'queued' where o.org_id = p_org and o.status = 'sending' and o.claimed_at < now() - interval '15 minutes';
  return query
  with pick as (select x.id from hr.outbox x where x.org_id = p_org and x.status = 'queued' order by x.id
                limit least(greatest(coalesce(p_limit, 50), 1), 200) for update skip locked)
  update hr.outbox o set status = 'sending', claimed_at = now(), attempts = o.attempts + 1
  from pick where o.id = pick.id
  returning o.id, o.channel, o.address, o.subject, o.body, v_provider;
end $$;

create or replace function hr.outbox_done(p_id bigint, p_ok boolean, p_provider text, p_ref text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare o hr.outbox;
begin
  select * into o from hr.outbox where id = p_id;
  if not found or auth.uid() is null or not hr._can_deliver(o.org_id) then raise exception 'You cannot update this message'; end if;
  if o.status <> 'sending' then return; end if;
  if p_ok then
    update hr.outbox set status = 'sent', provider = left(p_provider, 40), provider_ref = left(p_ref, 120), sent_at = now(), last_error = null where id = p_id;
  else
    update hr.outbox set status = case when attempts >= 3 then 'failed' else 'queued' end, provider = left(p_provider, 40),
           last_error = left(coalesce(p_error, 'Not sent'), 300) where id = p_id;
  end if;
end $$;

-- Results of a whole batch in one call: [{id, ok, provider, ref, error}].
create or replace function hr.outbox_done_many(p_org uuid, p_results jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null or not hr._can_deliver(p_org) then raise exception 'You cannot update these messages'; end if;
  if p_results is null or jsonb_typeof(p_results) <> 'array' then return 0; end if;
  update hr.outbox o set
    status = case when (x ->> 'ok')::boolean then 'sent' when o.attempts >= 3 then 'failed' else 'queued' end,
    provider = left(x ->> 'provider', 40),
    provider_ref = case when (x ->> 'ok')::boolean then left(x ->> 'ref', 120) end,
    sent_at = case when (x ->> 'ok')::boolean then now() end,
    last_error = case when (x ->> 'ok')::boolean then null else left(coalesce(x ->> 'error', 'Not sent'), 300) end
  from jsonb_array_elements(p_results) x
  where o.id = (x ->> 'id')::bigint and o.org_id = p_org and o.status = 'sending';
  get diagnostics n = row_count;
  return n;
end $$;

-- Counts and the latest messages, with addresses masked.
create or replace function hr.outbox_summary(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._can_deliver(p_org) then raise exception 'You cannot open delivery'; end if;
  return jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(s, c) from (select o.status s, count(*) c from hr.outbox o where o.org_id = p_org group by 1) q), '{}'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'channel', r.channel, 'status', r.status, 'subject', r.subject, 'to', r.who,
                         'address', r.masked, 'provider', r.provider, 'at', r.created_at, 'error', r.last_error) order by r.id desc)
                        from (select o.id, o.channel, o.status, o.subject, o.provider, o.created_at, o.last_error,
                                     coalesce(e.full_name, 'Someone') as who,
                                     case o.channel when 'email' then left(split_part(o.address, '@', 1), 2) || '***@' || split_part(o.address, '@', 2)
                                                    else '*****' || right(o.address, 3) end as masked
                              from hr.outbox o left join hr.employee e on e.org_id = o.org_id and e.user_id = o.user_id
                              where o.org_id = p_org order by o.id desc limit 20) r), '[]'::jsonb));
end $$;

-- ============================================================ 6. who to contact
create or replace function hr.who_to_contact(p_org uuid) returns table (role text, name text, email text)
language sql stable security definer set search_path = '' as $$
  select x.role, coalesce(e.full_name, nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, coalesce(e.email, u.email)::text
  from (select g.user_id, case g.role when 'hr_head' then 'HR Head' when 'hr_exec' then 'HR' else 'Payroll' end as role,
               case g.role when 'hr_head' then 1 when 'hr_exec' then 2 else 3 end as o
        from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec', 'payroll')
        union
        select t.user_id, 'HR Head', 1 from hr.team t where t.org_id = p_org) x
  join auth.users u on u.id = x.user_id
  left join hr.employee e on e.org_id = p_org and e.user_id = x.user_id
  where p_org in (select hr.my_orgs())
  order by x.o, 2 limit 30
$$;

-- ============================================================ 7. reports: roles and the list
-- Which report each role may open. HR Head and HR Executive: people reports. Payroll and HR Head: pay reports.
-- Accounts: pay reports (payroll cost as totals and large groups). Owner: headcount, attrition and payroll cost
-- totals only. HR Executive never sees pay.
create or replace function hr._rpt_allowed(p_org uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.subscribed(p_org) and auth.uid() is not null and case p_key
    when 'headcount' then hr.has_role(p_org, 'hr_exec') or hr.has_role(p_org, 'owner')
    when 'attrition' then hr.has_role(p_org, 'hr_exec') or hr.has_role(p_org, 'owner')
    when 'joiners_leavers' then hr.has_role(p_org, 'hr_exec')
    when 'probation_due' then hr.has_role(p_org, 'hr_exec')
    when 'leave_usage' then hr.has_role(p_org, 'hr_exec')
    when 'attendance' then hr.has_role(p_org, 'hr_exec')
    when 'attendance_trend' then hr.has_role(p_org, 'hr_exec')
    when 'birthdays' then hr.has_role(p_org, 'hr_exec')
    when 'expiring_docs' then hr.has_role(p_org, 'hr_exec')
    when 'faculty_qualifications' then hr.has_role(p_org, 'hr_exec')
    when 'payroll_cost' then hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts') or hr.has_role(p_org, 'owner')
    when 'statutory' then hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts')
    else false end, false)
$$;

create or replace function hr._rpt_defs() returns table (key text, title text, section text, about text, sort integer)
language sql immutable set search_path = '' as $$
  select * from (values
    ('headcount'::text, 'Headcount'::text, 'People'::text, 'How many people work here, by department, place, category or type, on any date.'::text, 1),
    ('joiners_leavers', 'Joiners and leavers', 'People', 'Who joined and who left between two dates.', 2),
    ('attrition', 'Attrition', 'People', 'Month by month: opening headcount, joiners, leavers, closing headcount and attrition percent.', 3),
    ('probation_due', 'Probation and confirmation due', 'People', 'People whose probation ends soon or has run past its date without a confirmation.', 4),
    ('birthdays', 'Birthdays and work anniversaries', 'People', 'Birthdays (day and month only) and work anniversaries in a month.', 5),
    ('expiring_docs', 'Documents expiring', 'People', 'Documents on file that expire soon or have already expired.', 6),
    ('faculty_qualifications', 'Faculty qualifications', 'People', 'Qualifications on record for teaching staff, for accreditation and survey returns.', 7),
    ('leave_usage', 'Leave usage and balances', 'Time', 'Leave credited, used and left, per person and leave type, for a year.', 8),
    ('attendance', 'Attendance for a month', 'Time', 'Late days, early exits, loss of pay and unexplained absence for each person.', 9),
    ('attendance_trend', 'Absence and lateness trend', 'Time', 'Month by month absentee and late rates for the whole organisation.', 10),
    ('payroll_cost', 'Payroll cost', 'Pay', 'Gross pay, deductions, net pay and employer cost by month, department, place or category. Approved runs only.', 11),
    ('statutory', 'Statutory summary', 'Pay', 'Provident fund, ESI, professional tax, labour welfare fund and tax deducted, month by month.', 12)) v(key, title, section, about, sort)
$$;

create or replace function hr.report_list(p_org uuid) returns table (key text, title text, section text, about text)
language sql stable security definer set search_path = '' as $$
  select d.key, d.title, d.section, d.about from hr._rpt_defs() d where hr._rpt_allowed(p_org, d.key) order by d.sort
$$;

-- Clean the filters once; every report then trusts them.
create or replace function hr._rpt_args(p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare a jsonb := '{}'; v text; s text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return a; end if;
  foreach v in array array['department', 'location', 'leave_type'] loop
    s := nullif(btrim(p ->> v), '');
    if s is not null then
      if s !~ '^[0-9]{1,15}$' then raise exception 'Choose a value from the list'; end if;
      a := a || jsonb_build_object(v, s::bigint);
    end if;
  end loop;
  s := nullif(btrim(p ->> 'category'), '');
  if s is not null then
    if s not in ('teaching', 'non_teaching', 'admin', 'support') then raise exception 'Choose a category from the list'; end if;
    a := a || jsonb_build_object('category', s);
  end if;
  s := nullif(btrim(p ->> 'type'), '');
  if s is not null then
    if s not in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting') then raise exception 'Choose an employment type from the list'; end if;
    a := a || jsonb_build_object('type', s);
  end if;
  foreach v in array array['as_on', 'from', 'to'] loop
    s := nullif(btrim(p ->> v), '');
    if s is not null then
      begin a := a || jsonb_build_object(v, s::date); exception when others then raise exception 'That is not a date'; end;
    end if;
  end loop;
  foreach v in array array['month', 'from_month', 'to_month'] loop
    s := nullif(btrim(p ->> v), '');
    if s is not null then
      if s ~ '^[0-9]{4}-[0-9]{2}$' then s := s || '-01'; end if;
      begin a := a || jsonb_build_object(v, date_trunc('month', s::timestamp)::date); exception when others then raise exception 'That is not a month'; end;
    end if;
  end loop;
  foreach v in array array['days', 'months', 'year', 'bmonth'] loop
    s := nullif(btrim(p ->> v), '');
    if s is not null then
      if s !~ '^[0-9]{1,4}$' then raise exception 'That is not a number'; end if;
      a := a || jsonb_build_object(v, s::integer);
    end if;
  end loop;
  foreach v in array array['group_by', 'kind', 'issues_only', 'include_expired'] loop
    s := nullif(btrim(p ->> v), '');
    if s is not null then
      if s !~ '^[a-z_01]{1,20}$' then raise exception 'Choose a value from the list'; end if;
      a := a || jsonb_build_object(v, s);
    end if;
  end loop;
  return a;
end $$;

-- Employees matching the department, place, category and type filters (any status).
create or replace function hr._rpt_emp(p_org uuid, a jsonb) returns setof hr.employee
language sql stable security definer set search_path = '' as $$
  select e.* from hr.employee e
  where e.org_id = p_org
    and (a ->> 'department' is null or e.department_id = (a ->> 'department')::bigint)
    and (a ->> 'location' is null or e.location_id = (a ->> 'location')::bigint)
    and (a ->> 'category' is null or e.staff_category = a ->> 'category')
    and (a ->> 'type' is null or e.employment_type = a ->> 'type')
$$;

-- ============================================================ 8. the reports
create or replace function hr._rpt_headcount(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_on date := coalesce((a ->> 'as_on')::date, hr.today()); v_by text := coalesce(a ->> 'group_by', 'department'); v_rows jsonb;
begin
  if v_by not in ('department', 'location', 'category', 'type', 'post_type', 'gender', 'designation') then raise exception 'Choose how to group the headcount'; end if;
  with e as (
    select case v_by
             when 'department' then coalesce(d.name, 'No department')
             when 'location' then coalesce(l.name, 'No location')
             when 'designation' then coalesce(g.name, 'No designation')
             when 'category' then coalesce(initcap(replace(x.staff_category, '_', ' ')), 'Not set')
             when 'type' then coalesce(initcap(replace(x.employment_type, '_', ' ')), 'Not set')
             when 'post_type' then coalesce(initcap(replace(x.post_type, '_', ' ')), 'Not set')
             else coalesce(initcap(x.gender), 'Not set') end as g
    from hr._rpt_emp(p_org, a) x
    left join hr.department d on d.id = x.department_id
    left join hr.location l on l.id = x.location_id
    left join hr.designation g on g.id = x.designation_id
    where coalesce(x.date_of_joining, x.created_at::date) <= v_on
      and not (x.status = 'left' and coalesce(x.date_of_leaving, x.updated_at::date) < v_on)),
  c as (select g, count(*) as n from e group by g),
  t as (select sum(n) as n from c),
  rws as (
    select jsonb_build_array(c.g, c.n, round(100.0 * c.n / nullif(t.n, 0), 1)) as r, 0 as o, c.n as n, c.g as g from c, t
    union all
    select jsonb_build_array('Total', t.n, 100), 1, t.n, '' from t where t.n is not null)
  select coalesce(jsonb_agg(r order by o, n desc, g), '[]'::jsonb) into v_rows from rws;
  return jsonb_build_object('columns', hr._cols('Group', 'Headcount:int', 'Share of total %:pct'), 'rows', v_rows,
                            'note', 'People employed on ' || to_char(v_on, 'DD Mon YYYY') || '.');
end $$;

create or replace function hr._rpt_joiners_leavers(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce((a ->> 'from')::date, date_trunc('month', hr.today()::timestamp)::date); v_to date := coalesce((a ->> 'to')::date, hr.today()); v_rows jsonb;
begin
  if v_to < v_from then raise exception 'The first date is after the last date'; end if;
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(z.d, z.ev, z.code, z.full_name, coalesce(dp.name, ''), coalesce(lc.name, ''), initcap(replace(z.employment_type, '_', ' '))) as r,
             row_number() over (order by z.d, z.full_name, z.ev) as ord
      from (select coalesce(x.date_of_joining, x.created_at::date) as d, 'Joined'::text as ev, x.code, x.full_name, x.department_id, x.location_id, x.employment_type
              from hr._rpt_emp(p_org, a) x
             where coalesce(x.date_of_joining, x.created_at::date) between v_from and v_to
            union all
            select coalesce(x.date_of_leaving, x.updated_at::date), 'Left', x.code, x.full_name, x.department_id, x.location_id, x.employment_type
              from hr._rpt_emp(p_org, a) x
             where x.status = 'left' and coalesce(x.date_of_leaving, x.updated_at::date) between v_from and v_to) z
      left join hr.department dp on dp.id = z.department_id
      left join hr.location lc on lc.id = z.location_id) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Date:date', 'Event', 'Code', 'Name', 'Department', 'Location', 'Type'), 'rows', v_rows);
end $$;

create or replace function hr._rpt_attrition(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_n integer := least(greatest(coalesce((a ->> 'months')::int, 12), 1), 24); v_rows jsonb;
begin
  with e as (select coalesce(x.date_of_joining, x.created_at::date) as j,
                    case when x.status = 'left' then coalesce(x.date_of_leaving, x.updated_at::date) end as l
             from hr._rpt_emp(p_org, a) x),
  m as (select d::date as m1, (d + interval '1 month')::date as m2
        from generate_series(date_trunc('month', hr.today()::timestamp) - make_interval(months => v_n - 1), date_trunc('month', hr.today()::timestamp), interval '1 month') d),
  s as (select m.m1,
          count(*) filter (where e.j < m.m1 and (e.l is null or e.l >= m.m1)) as op,
          count(*) filter (where e.j >= m.m1 and e.j < m.m2) as jn,
          count(*) filter (where e.l >= m.m1 and e.l < m.m2) as lv,
          count(*) filter (where e.j < m.m2 and (e.l is null or e.l >= m.m2)) as cl
        from m left join e on true group by m.m1),
  tot as (select (array_agg(op order by m1))[1] as op, sum(jn) as jn, sum(lv) as lv, (array_agg(cl order by m1 desc))[1] as cl,
                 avg((op + cl) / 2.0) as av from s),
  rws as (
    select jsonb_build_array(to_char(m1, 'Mon YYYY'), op, jn, lv, cl, round(100.0 * lv / nullif((op + cl) / 2.0, 0), 1)) as r, 0 as o, m1::text as k from s
    union all
    select jsonb_build_array('Whole period', op, jn, lv, cl, round(100.0 * lv / nullif(av, 0), 1)), 1, '' from tot)
  select coalesce(jsonb_agg(r order by o, k), '[]'::jsonb) into v_rows from rws;
  return jsonb_build_object('columns', hr._cols('Month', 'Opening headcount:int', 'Joiners:int', 'Leavers:int', 'Closing headcount:int', 'Attrition %:pct'), 'rows', v_rows,
                            'note', 'Attrition % = leavers divided by the average of opening and closing headcount. The whole-period figure uses the average over all months and is not scaled to a year.');
end $$;

create or replace function hr._rpt_probation_due(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_days integer := least(coalesce((a ->> 'days')::int, 60), 365); v_rows jsonb;
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(x.code, x.full_name, coalesce(d.name, ''), x.date_of_joining, x.probation_end, x.probation_end - hr.today()) as r,
             row_number() over (order by x.probation_end, x.full_name) as ord
      from hr._rpt_emp(p_org, a) x left join hr.department d on d.id = x.department_id
      where x.status <> 'left' and x.probation_end is not null and x.confirmation_date is null and x.probation_end <= hr.today() + v_days) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Joined:date', 'Probation ends:date', 'Days left:int'), 'rows', v_rows,
                            'note', 'A negative number of days means the probation date has passed and the person is not yet confirmed.');
end $$;

create or replace function hr._rpt_leave_usage(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_year integer := coalesce((a ->> 'year')::int, extract(year from hr.today())::int); v_rows jsonb;
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(e.code, e.full_name, coalesce(d.name, ''), t.name, x.credited, x.used, x.remaining) as r,
             row_number() over (order by e.full_name, e.id, t.name) as ord
      from (select l.employee_id, l.leave_type_id,
                   coalesce(sum(l.days) filter (where l.kind in ('allocation', 'accrual', 'carry_forward', 'comp_off') or (l.kind = 'adjustment' and l.days > 0)), 0) as credited,
                   coalesce(-sum(l.days) filter (where l.kind in ('leave', 'reversal')), 0) as used,
                   coalesce(sum(l.days), 0) as remaining
            from hr.leave_ledger l
            where l.org_id = p_org and l.year = v_year and (a ->> 'leave_type' is null or l.leave_type_id = (a ->> 'leave_type')::bigint)
            group by l.employee_id, l.leave_type_id) x
      join hr._rpt_emp(p_org, a) e on e.id = x.employee_id
      join hr.leave_type t on t.id = x.leave_type_id
      left join hr.department d on d.id = e.department_id) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Leave type', 'Credited:num', 'Used:num', 'Balance:num'), 'rows', v_rows,
                            'note', 'Figures are for leave cycles recorded under the year ' || v_year || '.');
end $$;

create or replace function hr._rpt_attendance(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_m date := coalesce((a ->> 'month')::date, date_trunc('month', hr.today()::timestamp)::date); v_rows jsonb; v_issues boolean := coalesce(a ->> 'issues_only', '') = '1';
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(e.code, e.full_name, coalesce(d.name, ''), s.working_days, s.present_days, s.paid_leave_days, s.lwp_days, s.absent_days,
                               s.late_days, s.early_exit_days, s.payable_days) as r,
             row_number() over (order by e.full_name, e.id) as ord
      from hr.attendance_summary_core(p_org, v_m) s
      join hr._rpt_emp(p_org, a) e on e.id = s.employee_id
      left join hr.department d on d.id = e.department_id
      where not v_issues or s.lwp_days > 0 or s.late_days > 0 or s.early_exit_days > 0) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Working days:num', 'Present:num', 'Paid leave:num', 'Loss of pay:num', 'Unexplained absence:num', 'Late days:int', 'Early exit days:int', 'Payable days:num'),
                            'rows', v_rows, 'note', 'Loss of pay includes unpaid leave and unexplained absence. Days not yet decided (today and later) are never counted as absent.');
end $$;

create or replace function hr._rpt_attendance_trend(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_n integer := least(greatest(coalesce((a ->> 'months')::int, 6), 1), 12); v_rows jsonb;
begin
  with m as (select d::date as m1 from generate_series(date_trunc('month', hr.today()::timestamp) - make_interval(months => v_n - 1), date_trunc('month', hr.today()::timestamp), interval '1 month') d),
  e as (select x.id from hr._rpt_emp(p_org, a) x),
  s as (select m.m1, count(*) as emps, sum(c.working_days) as wd, sum(c.present_days) as pr, sum(c.absent_days) as ab, sum(c.lwp_days) as lw, sum(c.late_days) as lt
        from m cross join lateral hr.attendance_summary_core(p_org, m.m1) c join e on e.id = c.employee_id group by m.m1)
  select coalesce(jsonb_agg(jsonb_build_array(to_char(m1, 'Mon YYYY'), emps, wd, pr, ab, lw, lt, round(100.0 * ab / nullif(wd, 0), 1), round(100.0 * lt / nullif(wd, 0), 1)) order by m1), '[]'::jsonb)
    into v_rows from s;
  return jsonb_build_object('columns', hr._cols('Month', 'People:int', 'Working days:num', 'Present:num', 'Unexplained absence:num', 'Loss of pay:num', 'Late days:int', 'Absent %:pct', 'Late %:pct'),
                            'rows', v_rows, 'note', 'Absent % and late % are against working days.');
end $$;

create or replace function hr._rpt_birthdays(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_m integer := coalesce((a ->> 'bmonth')::int, extract(month from hr.today())::int); v_kind text := coalesce(a ->> 'kind', 'both'); v_y integer := extract(year from hr.today())::int; v_rows jsonb;
begin
  if v_m not between 1 and 12 then raise exception 'Choose a month from 1 to 12'; end if;
  if v_kind not in ('birthday', 'anniversary', 'both') then raise exception 'Choose birthdays, anniversaries or both'; end if;
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(z.d::text || ' ' || to_char(make_date(2000, v_m, 1), 'Mon'), z.ev, z.code, z.full_name, coalesce(dp.name, ''), z.yrs) as r,
             row_number() over (order by z.d, z.full_name, z.ev) as ord
      from (select extract(day from x.date_of_birth)::int as d, 'Birthday'::text as ev, x.code, x.full_name, x.department_id, null::int as yrs
              from hr._rpt_emp(p_org, a) x
             where v_kind in ('birthday', 'both') and x.status <> 'left' and extract(month from x.date_of_birth) = v_m
            union all
            select extract(day from x.date_of_joining)::int, 'Work anniversary', x.code, x.full_name, x.department_id, v_y - extract(year from x.date_of_joining)::int
              from hr._rpt_emp(p_org, a) x
             where v_kind in ('anniversary', 'both') and x.status <> 'left' and extract(month from x.date_of_joining) = v_m
               and extract(year from x.date_of_joining) < v_y) z
      left join hr.department dp on dp.id = z.department_id) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Day', 'Event', 'Code', 'Name', 'Department', 'Years:int'), 'rows', v_rows,
                            'note', 'Birth year and age are never shown.');
end $$;

create or replace function hr._rpt_expiring_docs(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_days integer := least(coalesce((a ->> 'days')::int, 60), 365); v_expired boolean := coalesce(a ->> 'include_expired', '1') <> '0'; v_rows jsonb;
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(e.code, e.full_name, coalesce(d.name, ''), initcap(replace(x.kind, '_', ' ')), coalesce(x.title, ''), x.expires_on, x.expires_on - hr.today()) as r,
             row_number() over (order by x.expires_on, e.full_name) as ord
      from hr.document x join hr._rpt_emp(p_org, a) e on e.id = x.employee_id
      left join hr.department d on d.id = e.department_id
      where x.org_id = p_org and e.status <> 'left' and x.expires_on is not null and x.expires_on <= hr.today() + v_days
        and (v_expired or x.expires_on >= hr.today())) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Document type', 'Title', 'Expires on:date', 'Days left:int'), 'rows', v_rows,
                            'note', 'A negative number of days means the document has already expired.');
end $$;

create or replace function hr._rpt_faculty_qualifications(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; a2 jsonb := case when a ? 'category' then a else a || jsonb_build_object('category', 'teaching') end;
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(e.code, e.full_name, coalesce(d.name, ''), coalesce(g.name, ''),
               coalesce((select string_agg(initcap(replace(q.level, '_', ' ')) || ' ' || q.title || coalesce(', ' || q.year_passed, '') || case when q.verified then '' else ' (not verified)' end, '; ' order by q.year_passed nulls last)
                         from hr.qualification q where q.employee_id = e.id), 'None on record')) as r,
             row_number() over (order by e.full_name, e.id) as ord
      from hr._rpt_emp(p_org, a2) e
      left join hr.department d on d.id = e.department_id
      left join hr.designation g on g.id = e.designation_id
      where e.status <> 'left') q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Designation', 'Qualifications'), 'rows', v_rows,
                            'note', 'Teaching staff by default; choose another category to change that.');
end $$;

create or replace function hr._rpt_payroll_cost(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_to date := coalesce((a ->> 'to_month')::date, date_trunc('month', hr.today()::timestamp)::date);
  v_from date := coalesce((a ->> 'from_month')::date, (date_trunc('month', coalesce((a ->> 'to_month')::date, hr.today())::timestamp) - interval '5 months')::date);
  v_by text := coalesce(a ->> 'group_by', 'none');
  v_full boolean := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
  v_rows jsonb; v_note text;
begin
  if v_by not in ('none', 'department', 'location', 'category', 'type') then raise exception 'Choose how to group the cost'; end if;
  if v_to < v_from then raise exception 'The first month is after the last month'; end if;
  if (extract(year from v_to) * 12 + extract(month from v_to)) - (extract(year from v_from) * 12 + extract(month from v_from)) > 35 then raise exception 'Choose at most 36 months'; end if;
  v_note := 'Approved and paid runs only; reversed runs are left out. Employer cost is the employer''s statutory share on top of gross pay.'
    || case when v_full then '' else ' Any group of fewer than three people in a month is folded into the smallest larger group that month, and a month with fewer than three people is left out altogether, so no one''s pay can be worked out.' end;
  with s as (
    select p.month, p.employee_id,
           case v_by when 'department' then coalesce(p.snapshot ->> 'department', 'No department')
                     when 'location' then coalesce(p.snapshot ->> 'location', 'No location')
                     when 'category' then coalesce(initcap(replace(p.snapshot ->> 'category', '_', ' ')), 'Not set')
                     when 'type' then coalesce(initcap(replace(p.snapshot ->> 'employment_type', '_', ' ')), 'Not set')
                     else 'All employees' end as g,
           p.gross_pay as gp, p.total_deduction as td, p.net_pay as np, p.employer_cost_amount as ec
    from hr.payslip p join hr.payroll_run r on r.id = p.run_id
    where p.org_id = p_org and r.status in ('approved', 'paid') and p.month between v_from and v_to),
  monthly as (select month, g, count(distinct employee_id) as c, sum(gp) as gp, sum(td) as td, sum(np) as np, sum(ec) as ec from s group by month, g),
  -- everyone who may see every group
  fullrows as (select month, g, c, gp, td, np, ec from monthly where v_full),
  -- the owner and accounts: cells under three people are folded inside their own month, never across months
  mvis as (select * from monthly where not v_full and c >= 3),
  mrem as (select month, sum(c) as c, sum(gp) as gp, sum(td) as td, sum(np) as np, sum(ec) as ec from monthly where not v_full and c < 3 group by month),
  msmall as (select distinct on (month) month, g from mvis order by month, c, g),
  nfrows as (
    select v.month, case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then v.g || ' and smaller groups' else v.g end as g,
           v.c + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.c else 0 end as c,
           v.gp + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.gp else 0 end as gp,
           v.td + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.td else 0 end as td,
           v.np + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.np else 0 end as np,
           v.ec + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.ec else 0 end as ec
    from mvis v left join mrem r on r.month = v.month left join msmall m on m.month = v.month and m.g = v.g
    union all
    select r.month, 'Other (smaller groups)', r.c, r.gp, r.td, r.np, r.ec from mrem r where r.c >= 3),
  shown as (select * from fullrows union all select * from nfrows),
  months as (select distinct month from shown),
  tot as (select (select count(distinct s.employee_id) from s where s.month in (select month from months)) as c,
                 coalesce(sum(gp), 0) as gp, coalesce(sum(td), 0) as td, coalesce(sum(np), 0) as np, coalesce(sum(ec), 0) as ec from shown),
  o as (
    select to_char(month, 'Mon YYYY') as period, g, c, gp, td, np, ec, 0 as o1, month::text as o2, g as o3 from shown
    union all
    select 'Total', 'All employees', tot.c, tot.gp, tot.td, tot.np, tot.ec, 1, '', '' from tot where tot.c > 0)
  select coalesce(jsonb_agg(jsonb_build_array(period, g, c, gp, td, np, ec) order by o1, o2, o3), '[]'::jsonb) into v_rows from o;
  return jsonb_build_object('columns', hr._cols('Period', 'Group', 'People:int', 'Gross pay:money', 'Deductions:money', 'Net pay:money', 'Employer cost:money'), 'rows', v_rows, 'note', v_note);
end $$;

create or replace function hr._rpt_statutory(p_org uuid, a jsonb, p_cap integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_to date := coalesce((a ->> 'to_month')::date, date_trunc('month', hr.today()::timestamp)::date);
  v_from date := coalesce((a ->> 'from_month')::date, (date_trunc('month', coalesce((a ->> 'to_month')::date, hr.today())::timestamp) - interval '5 months')::date);
  v_rows jsonb;
begin
  if v_to < v_from then raise exception 'The first month is after the last month'; end if;
  if (extract(year from v_to) * 12 + extract(month from v_to)) - (extract(year from v_from) * 12 + extract(month from v_from)) > 35 then raise exception 'Choose at most 36 months'; end if;
  with s as (
    select l.month, count(*) as c, sum(l.gross) as gross, sum(l.pf_ee) as pf_ee, sum(l.vpf) as vpf, sum(l.epf_er) as epf_er, sum(l.eps_er) as eps_er,
           sum(l.edli_er) as edli, sum(l.pf_admin) as adm, sum(l.esi_ee) as esi_ee, sum(l.esi_er) as esi_er, sum(l.pt) as pt, sum(l.lwf_ee) as lwf_ee, sum(l.lwf_er) as lwf_er, sum(l.tds) as tds
    from hr.stat_ledger l where l.org_id = p_org and l.month between v_from and v_to group by l.month),
  rws as (
    select jsonb_build_array(to_char(month, 'Mon YYYY'), c, gross, pf_ee, vpf, epf_er, eps_er, edli, adm, esi_ee, esi_er, pt, lwf_ee, lwf_er, tds) as r, 0 as o, month::text as k from s
    union all
    select jsonb_build_array('Total', null, sum(gross), sum(pf_ee), sum(vpf), sum(epf_er), sum(eps_er), sum(edli), sum(adm), sum(esi_ee), sum(esi_er), sum(pt), sum(lwf_ee), sum(lwf_er), sum(tds)), 1, ''
      from s having count(*) > 0)
  select coalesce(jsonb_agg(r order by o, k), '[]'::jsonb) into v_rows from rws;
  return jsonb_build_object('columns', hr._cols('Month', 'People:int', 'Gross pay:money', 'Employee PF:money', 'Voluntary PF:money', 'Employer EPF:money', 'Employer EPS:money', 'EDLI:money', 'PF admin charges:money',
                                                'Employee ESI:money', 'Employer ESI:money', 'Professional tax:money', 'LWF employee:money', 'LWF employer:money', 'Tax deducted:money'), 'rows', v_rows,
                            'note', 'From the statutory ledger, which is posted when a payroll run is approved and cleared if the run is reversed.');
end $$;

-- ============================================================ 9. the one entry point
create or replace function hr.report(p_org uuid, p_key text, p_args jsonb default '{}'::jsonb, p_export boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a jsonb; v_cap integer := case when coalesce(p_export, false) then 20000 else 300 end; r jsonb; v_rows jsonb; v_n integer; v_more boolean;
  v_head text; v_body text; v_title text;
begin
  if auth.uid() is null or not hr._rpt_allowed(p_org, p_key) then raise exception 'You cannot open this report'; end if;
  select d.title into v_title from hr._rpt_defs() d where d.key = p_key;
  a := hr._rpt_args(p_args);
  -- the account owner and accounts work from totals: no filters that narrow payroll cost to a few people
  if p_key = 'payroll_cost' and not coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false) then
    a := jsonb_strip_nulls(jsonb_build_object('from_month', a -> 'from_month', 'to_month', a -> 'to_month', 'group_by', a -> 'group_by'));
  end if;
  r := case p_key
    when 'headcount' then hr._rpt_headcount(p_org, a, v_cap)
    when 'joiners_leavers' then hr._rpt_joiners_leavers(p_org, a, v_cap)
    when 'attrition' then hr._rpt_attrition(p_org, a, v_cap)
    when 'probation_due' then hr._rpt_probation_due(p_org, a, v_cap)
    when 'leave_usage' then hr._rpt_leave_usage(p_org, a, v_cap)
    when 'attendance' then hr._rpt_attendance(p_org, a, v_cap)
    when 'attendance_trend' then hr._rpt_attendance_trend(p_org, a, v_cap)
    when 'birthdays' then hr._rpt_birthdays(p_org, a, v_cap)
    when 'expiring_docs' then hr._rpt_expiring_docs(p_org, a, v_cap)
    when 'faculty_qualifications' then hr._rpt_faculty_qualifications(p_org, a, v_cap)
    when 'payroll_cost' then hr._rpt_payroll_cost(p_org, a, v_cap)
    when 'statutory' then hr._rpt_statutory(p_org, a, v_cap) end;
  v_n := jsonb_array_length(r -> 'rows');
  v_more := v_n > v_cap;
  if v_more then
    select jsonb_agg(w order by o) into v_rows from jsonb_array_elements(r -> 'rows') with ordinality t(w, o) where o <= v_cap;
    r := jsonb_set(r, '{rows}', v_rows);
    v_n := v_cap;
  end if;
  if coalesce(p_export, false) then
    -- the same access-log entry hr.log_export writes (kind export), with the report's name and filters; written here
    -- so a refused or failed build can never leave a download unlogged
    perform hr.log_event(p_org, 'export', 'exported', left('report:' || p_key, 60), null, v_title, null, jsonb_build_object('rows', v_n, 'filters', a));
    select string_agg(hr._rcsv(c ->> 'label'), ',' order by o) into v_head from jsonb_array_elements(r -> 'columns') with ordinality t(c, o);
    select string_agg(line, E'\r\n' order by ro) into v_body from (
      select ro, (select string_agg(case jsonb_typeof(cell) when 'number' then cell::text when 'null' then '' else hr._rcsv(cell #>> '{}') end, ',' order by co)
                  from jsonb_array_elements(w) with ordinality cc(cell, co)) as line
      from jsonb_array_elements(r -> 'rows') with ordinality rr(w, ro)) q;
    r := (r - 'rows') || jsonb_build_object('csv', v_head || coalesce(E'\r\n' || v_body, '') || case when v_more then E'\r\n"Stopped at 20000 rows. Narrow the filters to see the rest."' else '' end);
  elsif p_key in ('payroll_cost', 'statutory', 'birthdays', 'expiring_docs') then
    perform hr.log_view(p_org, 'report', p_key, v_title);
  end if;
  return r || jsonb_build_object('key', p_key, 'title', v_title, 'more', v_more);
end $$;

-- ============================================================ 10. the Home dashboard
-- Counts only. HR sees people, time and the latest payroll run's month and state; the owner sees headcount,
-- joiners, leavers and who is on leave. No salary figures anywhere.
create or replace function hr.home_dashboard(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_hr boolean; v_owner boolean; t date := hr.today(); r jsonb;
begin
  if auth.uid() is null or not hr.subscribed(p_org) then return null; end if;
  v_hr := coalesce(hr.has_role(p_org, 'hr_exec'), false); v_owner := coalesce(hr.has_role(p_org, 'owner'), false);
  if not (v_hr or v_owner) then return null; end if;
  r := jsonb_build_object(
    'headcount', hr._active_count(p_org, t),
    'joined_30', (select count(*) from hr.employee e where e.org_id = p_org and coalesce(e.date_of_joining, e.created_at::date) between t - 30 and t),
    'left_30', (select count(*) from hr.employee e where e.org_id = p_org and e.status = 'left' and coalesce(e.date_of_leaving, e.updated_at::date) between t - 30 and t),
    'on_leave_today', (select count(distinct q.employee_id) from hr.leave_request q where q.org_id = p_org and q.status = 'approved' and t between q.from_date and q.to_date));
  if v_hr then
    r := r || jsonb_build_object(
      'pending_approvals', (select count(*) from hr.leave_request q where q.org_id = p_org and q.status = 'pending')
                         + (select count(*) from hr.regularisation q where q.org_id = p_org and q.status = 'pending')
                         + (select count(*) from hr.comp_off q where q.org_id = p_org and q.status = 'pending'),
      'probation_30', (select count(*) from hr.employee e where e.org_id = p_org and e.status <> 'left' and e.confirmation_date is null and e.probation_end <= t + 30),
      'docs_30', (select count(*) from hr.document d join hr.employee e on e.id = d.employee_id where d.org_id = p_org and e.status <> 'left' and d.expires_on between t and t + 30),
      'docs_expired', (select count(*) from hr.document d join hr.employee e on e.id = d.employee_id where d.org_id = p_org and e.status <> 'left' and d.expires_on < t),
      'birthdays_7', (select count(*) from hr.employee e where e.org_id = p_org and e.status <> 'left' and e.date_of_birth is not null
                      and to_char(e.date_of_birth, 'MMDD') in (select to_char(t + i, 'MMDD') from generate_series(0, 7) i)));
  end if;
  if coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts'), false) then
    r := r || jsonb_build_object('latest_run', (select jsonb_build_object('month', x.month, 'status', x.status, 'employees', x.employee_count)
                                               from hr.payroll_run x where x.org_id = p_org order by x.month desc, x.id desc limit 1));
  end if;
  return r;
end $$;

-- ============================================================ 11. grants
revoke all on hr.notify_setting, hr.notification, hr.notification_pref, hr.outbox from public, anon, authenticated;
grant select on hr.notification, hr.notification_pref to authenticated;
grant all on hr.notify_setting, hr.notification, hr.notification_pref, hr.outbox to service_role;

do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'hr'::regnamespace
             and p.proname in ('_cols', '_rcsv', '_hr_users', '_approver_users', 'notification_kinds', '_notify_many', 'zz_notify_request', 'zz_notify_payroll',
               'zz_notify_interview', 'notify_scan', 'my_bell', 'my_notifications', 'mark_notification_read', 'mark_all_notifications_read',
               'my_notification_prefs', 'save_notification_prefs', '_can_deliver', 'notify_get', 'notify_save', 'outbox_claim', 'outbox_done',
               'outbox_done_many', 'outbox_summary', 'who_to_contact', '_rpt_allowed', '_rpt_defs', 'report_list', '_rpt_args', '_rpt_emp', '_rpt_headcount',
               '_rpt_joiners_leavers', '_rpt_attrition', '_rpt_probation_due', '_rpt_leave_usage', '_rpt_attendance', '_rpt_attendance_trend',
               '_rpt_birthdays', '_rpt_expiring_docs', '_rpt_faculty_qualifications', '_rpt_payroll_cost', '_rpt_statutory', 'report', 'home_dashboard')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname in ('my_bell', 'my_notifications', 'mark_notification_read', 'mark_all_notifications_read', 'my_notification_prefs', 'save_notification_prefs',
                     'notify_get', 'notify_save', 'outbox_claim', 'outbox_done', 'outbox_done_many', 'outbox_summary', 'who_to_contact', 'report_list', 'report', 'home_dashboard') then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $g$;

-- ============================================================ 12. nightly job (08:00 India time)
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('hr-notify-scan'); exception when others then null; end;
    perform cron.schedule('hr-notify-scan', '30 2 * * *', 'select hr.notify_scan();');
  end if;
end $cron$;

commit;

notify pgrst, 'reload schema';
