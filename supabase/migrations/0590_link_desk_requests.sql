-- 0590 Product links (LINK-D, part 1): Eternity Desk "Requests" inbox inside every product, and "My requests".
--
-- Links (core.link_def): desk_campustwin_requests, desk_hr_requests, desk_finance_requests, desk_ops_requests,
-- desk_alumni_requests, desk_placement_requests. A link runs only when the account has both products and it is switched on.
--
-- Which Desk queues a product sees is a Desk admin decision: desk.link_inbox(org, product, team). Product staff never pick
-- queues themselves (they could otherwise pull another office's tickets into their inbox).
--
-- Screens call Desk's own functions live (nothing is copied out of Desk, so a ticket later marked confidential is gone from
-- every product at once):
--   public.desk_req_list / desk_req_get / desk_req_reply      the product's Requests inbox (product staff, no Desk seat)
--   public.desk_my_requests / desk_my_request_new / _get / _reply   students and staff raise and follow their own requests
--                                                              (CampusTwin and HR; the person is taken from the session)
--   public.desk_inbox_map / desk_inbox_map_set                 Desk admin: which Desk teams feed which product
-- Confidentiality (Desk M4): a ticket NEVER reaches another product when it is confidential, of a confidential type, a
-- statutory case (workflow or committee), any grievance, anonymous, redacted or merged. Internal notes are never shown.
-- Replies are written as the product person (author "<name> (HR)") through the same message path as Desk agents, so the
-- requester sees them on the tracker and by email; each reply/status change is logged in core.link_desk_action and
-- core.audit_event.

begin;

-- ------------------------------------------------------------ links
select core.link_register('desk_campustwin_requests', 'desk', 'campustwin', 'Requests inbox in CampusTwin',
  'Eternity Desk requests for the queues you choose appear in CampusTwin for office staff to answer, and students and staff raise requests from their CampusTwin dashboard ("My requests"). Confidential and statutory cases never leave Desk.',
  '{}'::jsonb, 40::smallint);
select core.link_register('desk_hr_requests', 'desk', 'hr', 'Requests inbox in HR',
  'Eternity Desk requests for the queues you choose appear in Eternity HR for HR staff to answer, and employees raise requests from HR ("My requests"). Grievances and confidential cases never leave Desk.',
  '{}'::jsonb, 41::smallint);
select core.link_register('desk_finance_requests', 'desk', 'finance', 'Requests inbox in Finance',
  'Eternity Desk requests for the queues you choose (for example fee or vendor queries) appear in Eternity Finance for accountants to answer. Confidential cases never leave Desk.',
  '{}'::jsonb, 42::smallint);
select core.link_register('desk_ops_requests', 'desk', 'ops', 'Requests inbox in Operations',
  'Eternity Desk requests for the queues you choose (hostel, transport, facilities, library) appear in Eternity Operations for the office to answer. Confidential cases never leave Desk.',
  '{}'::jsonb, 43::smallint);
select core.link_register('desk_alumni_requests', 'desk', 'alumni', 'Requests inbox in Alumni',
  'Eternity Desk requests for the queues you choose appear in Eternity Alumni for the alumni office to answer. Confidential cases never leave Desk.',
  '{}'::jsonb, 44::smallint);
select core.link_register('desk_placement_requests', 'desk', 'placement', 'Requests inbox in Placement',
  'Eternity Desk requests for the queues you choose appear in Eternity Placement for the placement office to answer. Confidential cases never leave Desk.',
  '{}'::jsonb, 45::smallint);

-- ------------------------------------------------------------ Desk: which teams feed which product (Desk admin only)
create table if not exists desk.link_inbox (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  product    text not null check (product in ('campustwin', 'hr', 'finance', 'ops', 'alumni', 'placement')),
  team_id    bigint not null,
  name       text,                      -- the team's name when mapped (shown in the audit trail)
  added_by   uuid,
  added_at   timestamptz not null default now(),
  primary key (org_id, product, team_id),
  foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete cascade
);
create index if not exists link_inbox_team on desk.link_inbox (team_id);
alter table desk.link_inbox enable row level security;
revoke all on desk.link_inbox from public, anon, authenticated;
grant select on desk.link_inbox to service_role;
drop trigger if exists audit_change on desk.link_inbox;
create trigger audit_change after insert or delete or update on desk.link_inbox for each row execute function desk.audit_change();

-- what product staff did on Desk tickets (also the idempotency of their replies)
create table if not exists core.link_desk_action (
  id           bigint generated always as identity primary key,
  account_id   uuid not null references core.institution_account(id) on delete cascade,
  product      text not null,
  product_org  uuid,
  desk_org     uuid not null,
  ticket_id    bigint not null,
  message_id   bigint,
  action       text not null check (action in ('reply', 'status', 'request')),
  status_to    text,
  actor        uuid,
  actor_email  text,
  idem_key     text not null check (char_length(idem_key) between 8 and 120),
  at           timestamptz not null default now(),
  unique (account_id, idem_key)
);
create index if not exists link_desk_action_ticket on core.link_desk_action (desk_org, ticket_id);
alter table core.link_desk_action enable row level security;
revoke all on core.link_desk_action from public, anon, authenticated;
grant select on core.link_desk_action to service_role;

-- ------------------------------------------------------------ helpers
create or replace function core.desk_product_label(p_product text) returns text
language sql immutable set search_path = '' as $$
  select case p_product when 'campustwin' then 'CampusTwin' when 'hr' then 'HR' when 'finance' then 'Finance' when 'ops' then 'Operations'
                        when 'alumni' then 'Alumni' when 'placement' then 'Placement' else p_product end
$$;

-- Product staff who may work the Requests inbox (no Desk seat needed). Never the Eternity operator.
create or replace function core.desk_req_staff(p_product text, p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_org is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  if p_product in ('campustwin', 'ops') then
    if p_org is distinct from (select s.org_id from public.school s where s.id = public.current_school_id()) or app.my_staff_id() is null then return false; end if;
    if p_product = 'campustwin' then
      return coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false) or coalesce(app.is_office(), false) or coalesce(app.is_principal(), false);
    end if;
    return coalesce(app.ops_admin(), false) or coalesce(cardinality(app.ops_head_areas(false)) > 0, false);
  end if;
  return case p_product
    when 'hr'        then coalesce(hr.is_admin(p_org), false)
    when 'finance'   then coalesce(fin.role(p_org) in ('admin', 'accountant'), false)
    when 'alumni'    then coalesce(alum.role(p_org) in ('admin', 'editor'), false)
    when 'placement' then coalesce(plc._rec_office(p_org), false)
    else false end;
end $$;

-- product org, account, Desk org, whether the link is on
create or replace function core.desk_req_ctx(p_product text, p_org uuid, out product_org uuid, out account uuid, out desk_org uuid, out link_on boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_product not in ('campustwin', 'hr', 'finance', 'ops', 'alumni', 'placement') then link_on := false; return; end if;
  product_org := core.link_org_for(p_product, p_org);
  account := core.account_of_org(product_org);
  link_on := account is not null and core.link_on(account, 'desk_' || p_product || '_requests');
  if link_on then
    select o.id into desk_org from core.organisation o
     where o.id in (select x from core.account_orgs(account, 'desk') x) order by o.created_at, o.id limit 1;
    link_on := desk_org is not null;
  end if;
end $$;

-- The one confidentiality rule for every product view of a Desk ticket.
create or replace function desk.link_inbox_ok(t desk.ticket, p_product text) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.id is not null and t.merged_into is null and not t.confidential and not t.anonymous and t.redacted_at is null
     and t.workflow_id is null and t.committee_id is null and t.kind <> 'grievance'
     and not exists (select 1 from desk.ticket_type ty where ty.org_id = t.org_id and ty.id = t.type_id and (ty.confidential or ty.workflow_id is not null))
     and exists (select 1 from desk.link_inbox l where l.org_id = t.org_id and l.product = p_product and l.team_id = t.team_id)
$$;

create or replace function core.desk_actor_name(p_product text) returns text
language sql stable security definer set search_path = '' as $$
  select left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
                       split_part(u.email, '@', 1), 'Staff'), 130) || ' (' || core.desk_product_label(p_product) || ')'
  from auth.users u where u.id = auth.uid()
$$;

-- ------------------------------------------------------------ the product's Requests inbox
-- p_view: open (default) | attention | done
create or replace function public.desk_req_list(p_product text, p_org uuid default null, p_view text default 'open',
                                                p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; v_lim integer := least(greatest(coalesce(p_limit, 50), 1), 100); v_rows jsonb; v_n integer; v_teams jsonb;
begin
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not core.desk_req_staff(p_product, c.product_org) then return jsonb_build_object('can', false); end if;
  if not c.link_on then return jsonb_build_object('can', true, 'on', false); end if;
  select coalesce(jsonb_agg(tu.name order by tu.name), '[]'::jsonb) into v_teams
    from desk.link_inbox l join desk.team_unit tu on tu.org_id = l.org_id and tu.id = l.team_id where l.org_id = c.desk_org and l.product = p_product;
  with vis as (
    select t.* from desk.ticket t
     where t.org_id = c.desk_org
       and t.team_id in (select l.team_id from desk.link_inbox l where l.org_id = c.desk_org and l.product = p_product)
       and desk.link_inbox_ok(t, p_product)),
  pick as (
    select v.* from vis v
     where case coalesce(p_view, 'open') when 'done' then v.status in ('resolved', 'closed')
                when 'attention' then v.status not in ('resolved', 'closed') and v.needs_attention
                else v.status not in ('resolved', 'closed') end
     order by case when coalesce(p_view, 'open') = 'done' then null else v.needs_attention end desc nulls last,
              coalesce(v.last_message_at, v.created_at) desc, v.id desc
     limit v_lim + 1 offset greatest(coalesce(p_offset, 0), 0))
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'ref', p.ref, 'subject', p.subject, 'status', p.status, 'priority', p.priority,
           'type', (select ty.name from desk.ticket_type ty where ty.org_id = p.org_id and ty.id = p.type_id),
           'team', (select tu.name from desk.team_unit tu where tu.org_id = p.org_id and tu.id = p.team_id),
           'requester', p.requester_name, 'requester_kind', p.requester_kind, 'needs_attention', p.needs_attention,
           'created_at', p.created_at, 'last_at', coalesce(p.last_message_at, p.created_at),
           'due', case when p.status in ('resolved', 'closed') then null else coalesce(p.resolve_due, p.resolve_by) end)
           order by case when coalesce(p_view, 'open') = 'done' then null else p.needs_attention end desc nulls last,
                    coalesce(p.last_message_at, p.created_at) desc, p.id desc), '[]'::jsonb), count(*)
    into v_rows, v_n from pick p;
  return jsonb_build_object('can', true, 'on', true, 'teams', v_teams,
    'rows', (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from jsonb_array_elements(v_rows) with ordinality q(e, o) where o <= v_lim),
    'has_more', v_n > v_lim,
    'counts', (select jsonb_build_object('open', count(*) filter (where t.status not in ('resolved', 'closed')),
                                         'attention', count(*) filter (where t.status not in ('resolved', 'closed') and t.needs_attention))
                 from desk.ticket t
                where t.org_id = c.desk_org and t.status not in ('resolved', 'closed')
                  and t.team_id in (select l.team_id from desk.link_inbox l where l.org_id = c.desk_org and l.product = p_product)
                  and desk.link_inbox_ok(t, p_product)));
end $$;

create or replace function public.desk_req_get(p_product text, p_org uuid, p_ticket bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; t desk.ticket; ty desk.ticket_type;
begin
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not c.link_on or not core.desk_req_staff(p_product, c.product_org) then return null; end if;
  select * into t from desk.ticket where id = p_ticket and org_id = c.desk_org;
  if t.id is null or not desk.link_inbox_ok(t, p_product) then return null; end if;
  select * into ty from desk.ticket_type where org_id = t.org_id and id = t.type_id;
  return jsonb_build_object(
    'id', t.id, 'ref', t.ref, 'subject', t.subject, 'description', t.description, 'status', t.status, 'priority', t.priority,
    'type', ty.name, 'team', (select tu.name from desk.team_unit tu where tu.org_id = t.org_id and tu.id = t.team_id),
    'requester', t.requester_name, 'requester_kind', t.requester_kind, 'source', t.source,
    'created_at', t.created_at, 'updated_at', t.updated_at, 'resolved_at', t.resolved_at,
    'due', case when t.status in ('resolved', 'closed') then null else coalesce(t.resolve_due, t.resolve_by) end,
    'answers', coalesce((select jsonb_agg(jsonb_build_object('label', f.label, 'value', t.answers -> f.key) order by f.sort, f.id)
                           from desk.form_field f where f.form_id = ty.form_id and t.answers ? f.key), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from', m.author_kind, 'name', m.author_name, 'body', m.body,
                                                              'at', m.created_at, 'formal', m.formal,
                                                              'files', (select count(*) from desk.attachment a where a.message_id = m.id)) order by m.id)
                            from desk.message m where m.ticket_id = t.id and not m.internal), '[]'::jsonb),
    'files', (select count(*) from desk.attachment a where a.ticket_id = t.id));
end $$;

-- Reply and/or change status (in_progress | waiting | resolved). p_idem: a one-time key from the form (double submits post once).
-- Returns null when done, else a message for the person.
create or replace function public.desk_req_reply(p_product text, p_org uuid, p_ticket bigint, p_body text, p_then text, p_idem text) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; t desk.ticket; v_body text := nullif(btrim(p_body), ''); v_msg bigint; v_email text; v_id bigint;
begin
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not core.desk_req_staff(p_product, c.product_org) then return 'You cannot answer requests here.'; end if;
  if not c.link_on then return 'The Requests link with Eternity Desk is switched off.'; end if;
  if p_idem is null or char_length(p_idem) not between 8 and 100 then return 'Please reload the page and try again.'; end if;
  if p_then is not null and p_then not in ('in_progress', 'waiting', 'resolved') then return 'Choose a valid status.'; end if;
  if v_body is null and p_then is null then return 'Write a reply or choose a status.'; end if;
  if v_body is not null and char_length(v_body) > 8000 then return 'Keep the reply under 8,000 characters.'; end if;
  select * into t from desk.ticket where id = p_ticket and org_id = c.desk_org for update;
  if t.id is null or not desk.link_inbox_ok(t, p_product) then return 'This request is not in your inbox.'; end if;
  if exists (select 1 from core.link_desk_action a where a.account_id = c.account and a.idem_key = p_product || ':' || p_idem) then return null; end if;
  if t.status = 'closed' then return 'This request is closed in Eternity Desk.'; end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  if v_body is not null then
    insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, formal, via, mentions)
    values (t.org_id, t.id, 'agent', auth.uid(), core.desk_actor_name(p_product), v_body, false, false, 'agent', '{}') returning id into v_msg;
  end if;
  if p_then is not null and p_then is distinct from (select x.status from desk.ticket x where x.id = t.id) then
    update desk.ticket set status = p_then where id = t.id;
  end if;
  insert into core.link_desk_action (account_id, product, product_org, desk_org, ticket_id, message_id, action, status_to, actor, actor_email, idem_key)
  values (c.account, p_product, c.product_org, c.desk_org, t.id, v_msg, case when v_msg is null then 'status' else 'reply' end, p_then,
          auth.uid(), v_email, p_product || ':' || p_idem) returning id into v_id;
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (c.product_org, p_product, auth.uid(), v_email, case when v_msg is null then 'link.desk_status' else 'link.desk_reply' end,
          'desk_ticket', t.ref, jsonb_build_object('desk_org', c.desk_org, 'ticket', t.id, 'message', v_msg, 'status', p_then));
  return null;
end $$;

-- ------------------------------------------------------------ "My requests" (CampusTwin and HR)
-- The person is taken from the session, never from the screen: CampusTwin student / staff, HR employee.
create or replace function core.desk_my_person(p_product text, p_org uuid, out person_ref text, out kind text, out name text,
                                               out email text, out student_ref text, out employee_code text, out campus text)
language plpgsql stable security definer set search_path = '' as $$
declare v_stu bigint; v_staff bigint; e record;
begin
  if auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return; end if;
  select u.email into email from auth.users u where u.id = auth.uid();
  if p_product = 'campustwin' then
    if p_org is distinct from (select s.org_id from public.school s where s.id = public.current_school_id()) then return; end if;
    campus := (select s.slug from public.school s where s.id = public.current_school_id());
    v_stu := app.me_student();
    if v_stu is not null then
      select 'campustwin:student:' || st.id, 'student', st.full_name, coalesce(st.university_reg_no, st.admission_no)
        into person_ref, kind, name, student_ref from public.student st where st.id = v_stu and st.school_id = public.current_school_id();
      return;
    end if;
    v_staff := app.my_staff_id();
    if v_staff is not null then
      select 'campustwin:staff:' || sf.id, 'staff', sf.full_name, sf.employee_code
        into person_ref, kind, name, employee_code from public.staff sf where sf.id = v_staff and sf.school_id = public.current_school_id();
    end if;
  elsif p_product = 'hr' then
    select x.id, x.full_name, x.code into e from hr.employee x
     where x.org_id = p_org and x.user_id = auth.uid() and coalesce(x.status, 'active') not in ('exited', 'left', 'inactive') and hr.subscribed(p_org) limit 1;
    if e.id is not null then person_ref := 'hr:employee:' || e.id; kind := 'staff'; name := e.full_name; employee_code := e.code; end if;
  end if;
end $$;

create or replace function public.desk_my_requests(p_product text, p_org uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_list jsonb;
begin
  if p_product not in ('campustwin', 'hr') then return jsonb_build_object('can', false); end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null then return jsonb_build_object('can', false); end if;
  select * into me from core.desk_my_person(p_product, c.product_org);
  if me.person_ref is null then return jsonb_build_object('can', false); end if;
  if not c.link_on then return jsonb_build_object('can', true, 'on', false); end if;
  v_list := desk.api_list(c.desk_org, me.person_ref, null, 30, 0);
  return jsonb_build_object('can', true, 'on', true, 'kind', me.kind,
    'form_open', coalesce((select s.form_open from desk.settings s where s.org_id = c.desk_org), false) and desk.writable(c.desk_org),
    'types', (select coalesce(jsonb_agg(x - 'anonymous_allowed' - 'allow_media'), '[]'::jsonb) from jsonb_array_elements(desk._types_json(c.desk_org, me.kind)) x),
    'rows', v_list -> 'rows', 'has_more', v_list -> 'has_more');
end $$;

-- p_in: {type_id, subject, description, answers {key: value}}; p_idem: one-time key from the form (double submits create one request)
create or replace function public.desk_my_request_new(p_product text, p_org uuid, p_in jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; me record; ty desk.ticket_type; v_answers jsonb; r jsonb;
begin
  if p_product not in ('campustwin', 'hr') then raise exception 'Not available here'; end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null then raise exception 'Not available here'; end if;
  select * into me from core.desk_my_person(p_product, c.product_org);
  if me.person_ref is null then raise exception 'Only students and staff can raise requests here'; end if;
  if not c.link_on then raise exception 'Requests are not switched on for your institution'; end if;
  if p_idem is null or char_length(p_idem) not between 8 and 100 then raise exception 'Please reload the page and try again'; end if;
  if jsonb_typeof(p_in) is distinct from 'object' then raise exception 'Fill in the form'; end if;
  select * into ty from desk.ticket_type where org_id = c.desk_org and id = nullif(p_in ->> 'type_id', '')::bigint and active and public
     and audience in ('anyone', me.kind);
  if ty.id is null then raise exception 'Choose what your request is about'; end if;
  if nullif(btrim(p_in ->> 'subject'), '') is null then raise exception 'Add a short subject'; end if;
  if not exists (select 1 from desk.ticket t where t.org_id = c.desk_org and t.source_product = p_product and t.source_ref = 'myreq:' || p_idem)
     and not desk.rate_hit('myreq:' || me.person_ref, 10, 3600) then
    raise exception 'You have raised many requests in the last hour. Please wait a little.';
  end if;
  -- identity fields are filled from the session, never from the screen
  v_answers := case when jsonb_typeof(p_in -> 'answers') = 'object' then p_in -> 'answers' else '{}'::jsonb end;
  if ty.form_id is not null then
    select v_answers || coalesce(jsonb_object_agg(f.key, case when f.kind = 'student_ref' then to_jsonb(me.student_ref) else to_jsonb(me.employee_code) end), '{}'::jsonb)
      into v_answers from desk.form_field f
     where f.form_id = ty.form_id and f.active
       and ((f.kind = 'student_ref' and me.student_ref is not null) or (f.key in ('employee_id', 'employee_code') and me.employee_code is not null));
  end if;
  r := desk._create_ticket(c.desk_org, jsonb_build_object(
         'source', 'api', 'source_product', p_product, 'source_ref', 'myreq:' || p_idem, 'type_id', ty.id,
         'subject', left(btrim(p_in ->> 'subject'), 200), 'description', left(coalesce(nullif(btrim(p_in ->> 'description'), ''), btrim(p_in ->> 'subject')), 8000),
         'answers', v_answers, 'campus_ref', me.campus,
         'requester', jsonb_build_object('name', coalesce(me.name, 'Requester'), 'email', me.email, 'person_ref', me.person_ref, 'kind', me.kind, 'verified', true)), null);
  insert into core.link_desk_action (account_id, product, product_org, desk_org, ticket_id, action, actor, actor_email, idem_key)
  values (c.account, p_product, c.product_org, c.desk_org, (r ->> 'id')::bigint, 'request', auth.uid(), me.email, p_product || ':' || p_idem)
  on conflict (account_id, idem_key) do nothing;
  return jsonb_build_object('ref', r ->> 'ref', 'created', (r ->> 'created')::boolean);
end $$;

-- one of the person's own requests (the tracker view: no internal notes; confidential cases show only what they wrote)
create or replace function public.desk_my_request_get(p_product text, p_org uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_token uuid;
begin
  if p_product not in ('campustwin', 'hr') then return null; end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not c.link_on then return null; end if;
  select * into me from core.desk_my_person(p_product, c.product_org);
  if me.person_ref is null then return null; end if;
  v_token := desk.api_resolve(c.desk_org, p_ref, me.person_ref, null);
  if v_token is null then return null; end if;
  return desk.track_get(v_token) - 'org';
end $$;

create or replace function public.desk_my_request_reply(p_product text, p_org uuid, p_ref text, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_token uuid;
begin
  if p_product not in ('campustwin', 'hr') then return 'Not available here.'; end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not c.link_on then return 'Requests are not switched on for your institution.'; end if;
  select * into me from core.desk_my_person(p_product, c.product_org);
  if me.person_ref is null then return 'Not available here.'; end if;
  v_token := desk.api_resolve(c.desk_org, p_ref, me.person_ref, null);
  if v_token is null then return 'Request not found.'; end if;
  if nullif(btrim(p_body), '') is null then return 'Write your message.'; end if;
  if not desk.rate_hit('myreq-reply:' || me.person_ref, 30, 3600) then return 'Too many messages just now. Please wait a little.'; end if;
  perform desk.track_reply(v_token, left(btrim(p_body), 8000), null);
  return null;
exception when others then
  return sqlerrm;
end $$;

-- ------------------------------------------------------------ Desk admin: which teams feed which product
create or replace function public.desk_inbox_map(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid;
begin
  if not core.link_can_manage('desk', p_org) then return jsonb_build_object('can', false); end if;
  v_acc := core.account_of_org(p_org);
  return jsonb_build_object('can', true,
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'name', tu.name) order by tu.name) from desk.team_unit tu where tu.org_id = p_org and tu.active), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('product', p.code, 'name', core.desk_product_label(p.code), 'key', d.key,
                     'on', core.link_on(v_acc, d.key), 'has_product', core.account_subscribed(v_acc, p.code),
                     'teams', coalesce((select jsonb_agg(l.team_id order by l.team_id) from desk.link_inbox l where l.org_id = p_org and l.product = p.code), '[]'::jsonb))
                     order by d.sort)
                   from core.link_def d join lateral (select case when d.product_a = 'desk' then d.product_b else d.product_a end code) p on true
                  where d.key = 'desk_' || p.code || '_requests'), '[]'::jsonb));
end $$;

create or replace function public.desk_inbox_map_set(p_org uuid, p_product text, p_teams bigint[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_before jsonb; v_after jsonb;
begin
  if not core.link_can_manage('desk', p_org) then return 'Only the Desk admin can choose the queues.'; end if;
  if p_product not in ('campustwin', 'hr', 'finance', 'ops', 'alumni', 'placement') then return 'Unknown product.'; end if;
  if cardinality(coalesce(p_teams, '{}')) > 50 then return 'Choose at most 50 teams.'; end if;
  if exists (select 1 from unnest(coalesce(p_teams, '{}')) x where not exists (select 1 from desk.team_unit tu where tu.org_id = p_org and tu.id = x)) then
    return 'A chosen team was not found.';
  end if;
  select coalesce(jsonb_agg(name order by name), '[]'::jsonb) into v_before from desk.link_inbox where org_id = p_org and product = p_product;
  delete from desk.link_inbox where org_id = p_org and product = p_product and not (team_id = any (coalesce(p_teams, '{}')));
  insert into desk.link_inbox (org_id, product, team_id, name, added_by)
  select p_org, p_product, tu.id, tu.name, auth.uid() from desk.team_unit tu where tu.org_id = p_org and tu.id = any (coalesce(p_teams, '{}'))
  on conflict do nothing;
  select coalesce(jsonb_agg(name order by name), '[]'::jsonb) into v_after from desk.link_inbox where org_id = p_org and product = p_product;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, 'desk', auth.uid(), v_email, 'link.desk_inbox_mapped', 'link', 'desk_' || p_product || '_requests',
          jsonb_build_object('before', v_before, 'after', v_after));
  return null;
end $$;

-- ------------------------------------------------------------ grants
revoke all on function core.desk_product_label(text), core.desk_req_staff(text, uuid), core.desk_req_ctx(text, uuid),
  desk.link_inbox_ok(desk.ticket, text), core.desk_actor_name(text), core.desk_my_person(text, uuid) from public, anon, authenticated;
revoke all on function public.desk_req_list(text, uuid, text, integer, integer), public.desk_req_get(text, uuid, bigint),
  public.desk_req_reply(text, uuid, bigint, text, text, text), public.desk_my_requests(text, uuid), public.desk_my_request_new(text, uuid, jsonb, text),
  public.desk_my_request_get(text, uuid, text), public.desk_my_request_reply(text, uuid, text, text), public.desk_inbox_map(uuid),
  public.desk_inbox_map_set(uuid, text, bigint[]) from public, anon;
grant execute on function public.desk_req_list(text, uuid, text, integer, integer), public.desk_req_get(text, uuid, bigint),
  public.desk_req_reply(text, uuid, bigint, text, text, text), public.desk_my_requests(text, uuid), public.desk_my_request_new(text, uuid, jsonb, text),
  public.desk_my_request_get(text, uuid, text), public.desk_my_request_reply(text, uuid, text, text), public.desk_inbox_map(uuid),
  public.desk_inbox_map_set(uuid, text, bigint[]) to authenticated;

commit;
notify pgrst, 'reload schema';
