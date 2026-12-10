-- =============================================================================
-- 0972: tickets to Eternity, and our customer success (CSM) view (owner, 10 Dec 2026).
--
-- TICKETS. The institution's IT coordinator, head or main admin (core.it_access, 0970) raises a ticket to Eternity from
-- the Issues page, the "why can't they see it" checker or a plain form: title, description, product, priority, and the
-- issue's context attached automatically. Status: open / in_progress / waiting ("Waiting on you") / resolved. Replies both
-- ways. One list per institution ACCOUNT (every product of the institution sees the same tickets).
--   public.it_ticket_list / it_ticket_get / it_ticket_new / it_ticket_reply / it_ticket_set_status   (institution side;
--   jsonb, {error} on refusal)
--   core.csm_ticket_list / csm_ticket_get / csm_ticket_reply / csm_ticket_set_status                (Eternity side: the
--   console, service role; a platform owner sees all, a support officer only institutions assigned to them)
--
-- CSM VIEW (owner chose full access, memory csm-full-access): an ASSIGNED support officer reads their institutions without
-- waiting for a grant; every view is logged in the institution's access log as "CampusTwin Support: <name>" (0265
-- support_log_activity); writes still need the institution's "can make changes" grant (0265/0273, unchanged).
--   core.csm_can_see(email, school)       platform owner, or an active officer assigned to the school (or its university)
--   core.csm_account_health(email, school) plan, products, usage and adoption counts (no names, no money)
-- Grievance content is never part of the console (committee-confidential), also for the CSM.
-- Self-test: scripts/test-0972.sql. Idempotent.
-- =============================================================================
begin;

create table if not exists core.it_ticket (
  id              bigint generated always as identity primary key,
  account_id      uuid not null references core.institution_account(id) on delete cascade,
  org_id          uuid references core.organisation(id) on delete set null,
  school_id       bigint references public.school(id) on delete set null,
  title           text not null check (char_length(btrim(title)) between 3 and 160),
  body            text not null default '' check (char_length(body) <= 8000),
  product         text not null default 'other' check (product in ('campustwin', 'finance', 'hr', 'desk', 'ops', 'placement', 'alumni', 'other')),
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status          text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'resolved')),
  context         jsonb check (context is null or pg_column_size(context) <= 20000),
  idem            text check (idem is null or char_length(idem) between 8 and 80),
  created_by      uuid,
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  resolved_at     timestamptz
);
create index if not exists it_ticket_account on core.it_ticket (account_id, updated_at desc);
create index if not exists it_ticket_open on core.it_ticket (status, updated_at desc) where status <> 'resolved';
create unique index if not exists it_ticket_idem on core.it_ticket (account_id, idem) where idem is not null;

create table if not exists core.it_ticket_message (
  id        bigint generated always as identity primary key,
  ticket_id bigint not null references core.it_ticket(id) on delete cascade,
  side      text not null check (side in ('institution', 'eternity')),
  by_user   uuid,
  by_name   text,
  body      text not null check (char_length(btrim(body)) between 1 and 8000),
  at        timestamptz not null default now()
);
create index if not exists it_ticket_message_ticket on core.it_ticket_message (ticket_id, at);

do $do$ declare t text; begin
  foreach t in array array['it_ticket', 'it_ticket_message'] loop
    execute format('alter table core.%I enable row level security', t);
    execute format('revoke all on core.%I from public, anon, authenticated', t);
    execute format('grant all on core.%I to service_role', t);
  end loop;
end $do$;

insert into comms.notification_event_type (key, label, urgent, channels, sort) values
  ('it_ticket', 'Eternity answered your ticket', false, '{}', 925)
on conflict (key) do nothing;

-- ------------------------------------------------------------ helpers
create or replace function core._it_ref(p_id bigint) returns text
language sql immutable set search_path = '' as $$ select 'IT-' || lpad(p_id::text, 5, '0') $$;

create or replace function core._it_me_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.full_name from public.profile p where p.id = auth.uid()),
                  (select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email) from auth.users u where u.id = auth.uid()))
$$;

-- the CampusTwin campus behind an organisation (for notices), if any
create or replace function core._it_school_of(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.id from public.school s where s.org_id = p_org limit 1),
                  (select min(x) from core.account_schools(core.account_of_org(p_org)) x))
$$;

create or replace function core._it_ticket_json(t core.it_ticket) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'ref', core._it_ref(t.id), 'title', t.title, 'body', t.body, 'product', t.product,
    'priority', t.priority, 'status', t.status, 'context', t.context, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'created_by', t.created_by_name, 'resolved_at', t.resolved_at)
$$;

create or replace function core._it_messages(p_ticket bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'by', m.by_name, 'side', m.side, 'body', m.body, 'at', m.at) order by m.at, m.id), '[]'::jsonb)
    from core.it_ticket_message m where m.ticket_id = p_ticket
$$;

-- ------------------------------------------------------------ institution side
create or replace function public.it_ticket_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org);
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Only the IT coordinator, the head or the main admin can see tickets.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'ref', core._it_ref(t.id), 'title', t.title, 'product', t.product, 'priority', t.priority,
             'status', t.status, 'updated_at', t.updated_at, 'created_at', t.created_at, 'created_by', t.created_by_name,
             'replies', (select count(*) from core.it_ticket_message m where m.ticket_id = t.id),
             'waiting_on_you', t.status = 'waiting')
           order by (t.status = 'resolved'), t.updated_at desc)
      from (select * from core.it_ticket where account_id = v_acc order by updated_at desc limit 300) t), '[]'::jsonb));
end $$;

create or replace function public.it_ticket_get(p_org uuid, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into t from core.it_ticket where id = p_id and account_id = core.account_of_org(p_org);
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  return jsonb_build_object('ok', true, 'ticket', core._it_ticket_json(t), 'messages', core._it_messages(t.id));
end $$;

create or replace function public.it_ticket_new(p_org uuid, p_title text, p_body text, p_product text, p_priority text, p_context jsonb, p_idem text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_id bigint;
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Only the IT coordinator, the head or the main admin can raise tickets.'); end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 then return jsonb_build_object('error', 'Write a short title.'); end if;
  if char_length(coalesce(p_body, '')) > 8000 then return jsonb_build_object('error', 'The description is too long.'); end if;
  if coalesce(p_product, 'other') not in ('campustwin', 'finance', 'hr', 'desk', 'ops', 'placement', 'alumni', 'other') then return jsonb_build_object('error', 'Choose a product.'); end if;
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high', 'urgent') then return jsonb_build_object('error', 'Choose a priority.'); end if;
  if p_context is not null and pg_column_size(p_context) > 20000 then return jsonb_build_object('error', 'Too much detail attached.'); end if;
  if p_idem is not null then
    select id into v_id from core.it_ticket where account_id = v_acc and idem = p_idem;
    if v_id is not null then return jsonb_build_object('ok', true, 'id', v_id, 'ref', core._it_ref(v_id)); end if;
  end if;
  if (select count(*) from core.it_ticket where account_id = v_acc and created_at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('error', 'Too many tickets in the last hour. Add to an open one instead.');
  end if;
  insert into core.it_ticket (account_id, org_id, school_id, title, body, product, priority, context, idem, created_by, created_by_name)
  values (v_acc, p_org, core._it_school_of(p_org), btrim(p_title), coalesce(p_body, ''), coalesce(p_product, 'other'), coalesce(p_priority, 'normal'),
          p_context, nullif(btrim(coalesce(p_idem, '')), ''), auth.uid(), core._it_me_name())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'ref', core._it_ref(v_id));
end $$;

create or replace function public.it_ticket_reply(p_org uuid, p_id bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then return jsonb_build_object('error', 'Write a reply.'); end if;
  if char_length(p_body) > 8000 then return jsonb_build_object('error', 'The reply is too long.'); end if;
  select * into t from core.it_ticket where id = p_id and account_id = core.account_of_org(p_org) for update;
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  insert into core.it_ticket_message (ticket_id, side, by_user, by_name, body) values (t.id, 'institution', auth.uid(), core._it_me_name(), btrim(p_body));
  -- answering a "waiting on you" ticket, or writing on a resolved one, puts it back with Eternity
  update core.it_ticket set updated_at = now(), status = case when status in ('waiting', 'resolved') then 'open' else status end,
         resolved_at = case when status = 'resolved' then null else resolved_at end
   where id = t.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.it_ticket_set_status(p_org uuid, p_id bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if p_status not in ('resolved', 'open') then return jsonb_build_object('error', 'You can mark a ticket resolved, or open it again.'); end if;
  update core.it_ticket set status = p_status, updated_at = now(), resolved_at = case when p_status = 'resolved' then now() end
   where id = p_id and account_id = core.account_of_org(p_org);
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ Eternity side (console, service role)
create or replace function core._csm_officer(p_email text) returns bigint
language sql stable security definer set search_path = '' as $$
  select o.id from public.support_officer o where o.email = lower(btrim(coalesce(p_email, ''))) and o.active
$$;

create or replace function core._csm_is_owner(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner p where lower(p.email) = lower(btrim(coalesce(p_email, ''))))
$$;

-- the console person may see this school: a platform owner, or an officer assigned to it (no grant needed, 0972)
create or replace function core.csm_can_see(p_email text, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select core._csm_is_owner(p_email)
      or coalesce(core._csm_officer(p_email) in (select app.support_officers_for(p_school)), false)
$$;

-- accounts the console person may see (owner: all)
create or replace function core._csm_accounts(p_email text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from core.institution_account a where core._csm_is_owner(p_email)
  union
  select distinct core.account_of_school(s.id)
    from public.support_assignment sa join public.school s on s.id = sa.school_id or (sa.university_id is not null and s.university_id = sa.university_id)
   where sa.officer_id = core._csm_officer(p_email)
$$;

create or replace function core._csm_name(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select 'CampusTwin Support: ' || o.full_name from public.support_officer o where o.id = core._csm_officer(p_email)), 'Eternity team')
$$;

create or replace function core.csm_ticket_list(p_email text, p_status text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ref', core._it_ref(t.id), 'title', t.title, 'product', t.product, 'priority', t.priority,
           'status', t.status, 'updated_at', t.updated_at, 'created_at', t.created_at, 'created_by', t.created_by_name,
           'institution', coalesce(s.name, a.name), 'school_id', t.school_id,
           'replies', (select count(*) from core.it_ticket_message m where m.ticket_id = t.id))
         order by (t.status = 'resolved'), case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.updated_at desc), '[]'::jsonb)
    from (select * from core.it_ticket x
           where x.account_id in (select core._csm_accounts(p_email))
             and (p_status is null or (p_status = 'active' and x.status <> 'resolved') or x.status = p_status)
           order by x.updated_at desc limit 500) t
    join core.institution_account a on a.id = t.account_id
    left join public.school s on s.id = t.school_id
$$;

create or replace function core.csm_ticket_get(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  select * into t from core.it_ticket where id = p_id and account_id in (select core._csm_accounts(p_email));
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  return jsonb_build_object('ok', true, 'ticket', core._it_ticket_json(t) || jsonb_build_object('school_id', t.school_id,
           'institution', coalesce((select s.name from public.school s where s.id = t.school_id), (select a.name from core.institution_account a where a.id = t.account_id))),
         'messages', core._it_messages(t.id));
end $$;

create or replace function core._csm_notify(t core.it_ticket, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_staff bigint;
begin
  if t.school_id is null or t.created_by is null then return; end if;
  select p.staff_id into v_staff from public.profile p where p.id = t.created_by;
  if v_staff is null then return; end if;
  perform public.notify_safe(t.school_id, 'it_ticket', 'it_ticket:' || t.id || ':' || extract(epoch from now())::bigint, null, v_staff, null,
    jsonb_build_object('ref', core._it_ref(t.id)), 'Eternity answered ' || core._it_ref(t.id), left(p_text, 300), '/dashboard/it/tickets/' || t.id);
end $$;

create or replace function core.csm_ticket_reply(p_email text, p_id bigint, p_body text, p_status text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  if char_length(btrim(coalesce(p_body, ''))) = 0 then return jsonb_build_object('error', 'Write a reply.'); end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'waiting', 'resolved') then return jsonb_build_object('error', 'Unknown status.'); end if;
  select * into t from core.it_ticket where id = p_id and account_id in (select core._csm_accounts(p_email)) for update;
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  insert into core.it_ticket_message (ticket_id, side, by_name, body) values (t.id, 'eternity', core._csm_name(p_email), btrim(left(p_body, 8000)));
  update core.it_ticket set updated_at = now(), status = coalesce(p_status, case when status = 'open' then 'in_progress' else status end),
         resolved_at = case when coalesce(p_status, status) = 'resolved' then coalesce(resolved_at, now()) else null end
   where id = t.id;
  perform core._csm_notify(t, p_body);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.csm_ticket_set_status(p_email text, p_id bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('open', 'in_progress', 'waiting', 'resolved') then return jsonb_build_object('error', 'Unknown status.'); end if;
  update core.it_ticket set status = p_status, updated_at = now(), resolved_at = case when p_status = 'resolved' then now() end
   where id = p_id and account_id in (select core._csm_accounts(p_email));
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ account health (counts only; no names, no money)
create or replace function core.csm_account_health(p_email text, p_school bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_school(p_school); s record; r jsonb;
begin
  if not core.csm_can_see(p_email, p_school) then return jsonb_build_object('error', 'Not assigned to you.'); end if;
  select sc.id, sc.name, sc.slug, sc.plan, sc.status, sc.institution_type into s from public.school sc where sc.id = p_school;
  with
  stu as (select st.id from public.student st where st.school_id = p_school and st.status = 'active'),
  stf as (select st.id from public.staff st where st.school_id = p_school and st.left_on is null),
  par as (select distinct gs.guardian_id id from public.guardian_student gs where gs.student_id in (select id from stu)),
  logins as (
    select m.role, m.student_id, m.staff_id, m.guardian_id, u.last_sign_in_at
      from public.person_membership m left join auth.users u on u.id = m.user_id where m.school_id = p_school)
  select jsonb_build_object(
    'students', (select count(*) from stu), 'staff', (select count(*) from stf), 'parents', (select count(*) from par),
    'students_signed_in', (select count(distinct l.student_id) from logins l where l.role = 'student' and l.last_sign_in_at is not null and l.student_id in (select id from stu)),
    'staff_signed_in', (select count(distinct l.staff_id) from logins l where l.role = 'staff' and l.last_sign_in_at is not null and l.staff_id in (select id from stf)),
    'parents_signed_in', (select count(distinct l.guardian_id) from logins l where l.role = 'guardian' and l.last_sign_in_at is not null and l.guardian_id in (select id from par)),
    'active_30d_students', (select count(distinct l.student_id) from logins l where l.role = 'student' and l.last_sign_in_at > now() - interval '30 days'),
    'active_30d_staff', (select count(distinct l.staff_id) from logins l where l.role = 'staff' and l.last_sign_in_at > now() - interval '30 days'),
    'active_30d_parents', (select count(distinct l.guardian_id) from logins l where l.role = 'guardian' and l.last_sign_in_at > now() - interval '30 days'),
    'last_sign_in', (select max(l.last_sign_in_at) from logins l)) into r;
  return jsonb_build_object('ok', true,
    'school', jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'plan', s.plan, 'status', s.status, 'type', s.institution_type),
    'products', coalesce((select jsonb_agg(distinct jsonb_build_object('product', sub.product_code, 'status', sub.status))
                            from core.subscription sub join core.organisation o on o.id = sub.org_id where o.account_id = v_acc), '[]'::jsonb),
    'usage', r,
    'tickets_open', (select count(*) from core.it_ticket t where t.account_id = v_acc and t.status <> 'resolved'),
    'account_id', v_acc);
end $$;

-- ------------------------------------------------------------ grants
revoke all on function core._it_ref(bigint), core._it_me_name(), core._it_school_of(uuid), core._it_ticket_json(core.it_ticket), core._it_messages(bigint),
  core._csm_officer(text), core._csm_is_owner(text), core._csm_accounts(text), core._csm_name(text), core._csm_notify(core.it_ticket, text),
  core.csm_can_see(text, bigint), core.csm_ticket_list(text, text), core.csm_ticket_get(text, bigint), core.csm_ticket_reply(text, bigint, text, text),
  core.csm_ticket_set_status(text, bigint, text), core.csm_account_health(text, bigint) from public, anon, authenticated;
grant execute on function core.csm_can_see(text, bigint), core.csm_ticket_list(text, text), core.csm_ticket_get(text, bigint),
  core.csm_ticket_reply(text, bigint, text, text), core.csm_ticket_set_status(text, bigint, text), core.csm_account_health(text, bigint) to service_role;
revoke all on function public.it_ticket_list(uuid), public.it_ticket_get(uuid, bigint), public.it_ticket_new(uuid, text, text, text, text, jsonb, text),
  public.it_ticket_reply(uuid, bigint, text), public.it_ticket_set_status(uuid, bigint, text) from public, anon;
grant execute on function public.it_ticket_list(uuid), public.it_ticket_get(uuid, bigint), public.it_ticket_new(uuid, text, text, text, text, jsonb, text),
  public.it_ticket_reply(uuid, bigint, text), public.it_ticket_set_status(uuid, bigint, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
