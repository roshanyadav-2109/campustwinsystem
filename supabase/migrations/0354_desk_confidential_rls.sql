-- Eternity Desk, package D (2 of 2): confidential cases.
--
-- A confidential ticket (ICC / POSH, anti-ragging, SC/ST cell, or any type marked confidential) is visible ONLY to:
--   * people named on the case (desk.case_member),
--   * active, non-recused members of the committee the case is routed to (chair, member, secretary),
--   * the ombudsperson of that committee, and only once an appeal stage exists,
--   * the platform owner, only inside a logged break-glass window (read only).
-- The organisation owner and desk admins do NOT see it automatically. A desk admin can be added to ONE case by the
-- committee chair or presiding member, with a reason that is written to the case log and the access log.
--
-- This replaces package A's desk.can_see_ticket stub (same signature; the ordinary-ticket branch is A's, unchanged).
-- Every desk table that carries a ticket_id gets a RESTRICTIVE policy that hides rows of confidential tickets from
-- everyone who cannot see the ticket, whatever the permissive policies of other packages say. desk.cover_ticket_tables()
-- applies it to every such table and must be run again after a package adds one (a self-test fails if one is missing).
-- Idempotent.

begin;

-- Needs 0353 (and so A's 0346 and B's 0349: ticket.confidential, team_id, type_id).
do $chk$
begin
  if to_regclass('desk.ticket_stage') is null or not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket' and column_name = 'confidential')
     or not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket' and column_name = 'team_id') then
    raise exception 'Package D needs 0353 and package B (0349) applied first';
  end if;
end $chk$;

-- ------------------------------------------------------------ case team
create table if not exists desk.case_member (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  ticket_id  bigint not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  capacity   text not null check (capacity in ('presiding', 'member', 'secretary', 'investigator', 'counsellor', 'observer', 'intake', 'admin_added')),
  added_by   uuid,
  reason     text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid,
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create unique index if not exists case_member_active on desk.case_member (ticket_id, user_id) where removed_at is null;
create index if not exists case_member_user on desk.case_member (user_id) where removed_at is null;

-- Platform-owner emergency access: a reason, one hour, read only, visible to the organisation's desk admins.
create table if not exists desk.break_glass (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  ticket_id  bigint not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  reason     text not null check (char_length(btrim(reason)) between 15 and 1000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists break_glass_lookup on desk.break_glass (ticket_id, user_id, expires_at);

-- ------------------------------------------------------------ who is on the case team
-- (internal; not callable by users)
create or replace function desk._is_case_team(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from desk.ticket t where t.id = p_ticket) and (
    exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = auth.uid() and c.removed_at is null)
    or exists (select 1 from desk.ticket t join desk.committee_member m on m.committee_id = t.committee_id and m.user_id = auth.uid() and m.active
                where t.id = p_ticket and m.role in ('chair', 'member', 'secretary')
                  and (m.term_from is null or m.term_from <= desk.today()) and (m.term_to is null or m.term_to >= desk.today())
                  and not exists (select 1 from desk.committee_recusal r where r.ticket_id = t.id and r.user_id = auth.uid()))
    or exists (select 1 from desk.ticket t join desk.committee_member m on m.committee_id = t.committee_id and m.user_id = auth.uid() and m.active
                where t.id = p_ticket and m.role = 'ombudsperson'
                  and (m.term_from is null or m.term_from <= desk.today()) and (m.term_to is null or m.term_to >= desk.today())
                  and exists (select 1 from desk.ticket_stage s where s.ticket_id = t.id and s.is_appeal)
                  and not exists (select 1 from desk.committee_recusal r where r.ticket_id = t.id and r.user_id = auth.uid()))
  )
$$;

-- Replaces A's stub. Ordinary tickets: as before for agents, viewers and the platform owner; committee-only and ombudsperson-only people see their own cases. Confidential tickets: the case team, or a platform owner inside an open break-glass window.
create or replace function desk.can_see_ticket(p_org uuid, p_confidential boolean, p_team bigint, p_assignee uuid, p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    -- ordinary: agents and above, viewers and the platform owner see every ordinary ticket (A's rule);
    -- people who hold only a committee-member and/or ombudsperson grant see the cases they are on (the ombudsperson only once an appeal exists)
    when not coalesce(p_confidential, false) then desk.role(p_org) is not null and (
         desk.has_role(p_org, 'agent') or desk.is_platform_owner()
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer')
      or desk._is_case_team(p_ticket))
    else desk.role(p_org) is not null and (
         desk._is_case_team(p_ticket)
      or (desk.is_platform_owner() and exists (select 1 from desk.break_glass b where b.ticket_id = p_ticket and b.user_id = auth.uid() and b.expires_at > now())))
  end
$$;

-- For tables that hold ticket content: true when the caller can see the ticket (ordinary tickets: A's rule, narrowed only for
-- committee-only and ombudsperson-only people; confidential tickets: the case team).
create or replace function desk._conf_ok(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_ticket is null or desk._ticket_visible(p_ticket)
$$;

-- Writing to a confidential ticket's content needs a seat on the case team (a break-glass reader only reads).
create or replace function desk._conf_write_ok(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_ticket is null
      or not exists (select 1 from desk.ticket t where t.id = p_ticket and t.confidential)
      or desk._is_case_team(p_ticket)
$$;

-- ------------------------------------------------------------ the restrictive gate on every ticket-content table
create or replace function desk.cover_ticket_tables() returns integer
language plpgsql security definer set search_path = '' as $$
declare t record; n int := 0; v_cmd text;
begin
  for t in select c.relname from pg_class c
            where c.relnamespace = 'desk'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition and c.relname not in ('ticket', 'break_glass')
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'ticket_id' and not a.attisdropped) loop
    execute format('alter table desk.%I enable row level security', t.relname);
    execute format('drop policy if exists case_gate on desk.%I', t.relname);   -- (older name)
    execute format('drop policy if exists case_gate_select on desk.%I', t.relname);
    execute format('create policy case_gate_select on desk.%I as restrictive for select to authenticated using (desk._conf_ok(ticket_id))', t.relname);
    execute format('drop policy if exists case_gate_insert on desk.%I', t.relname);
    execute format('create policy case_gate_insert on desk.%I as restrictive for insert to authenticated with check (desk._conf_write_ok(ticket_id))', t.relname);
    foreach v_cmd in array array['update', 'delete'] loop
      execute format('drop policy if exists case_gate_%s on desk.%I', v_cmd, t.relname);
      execute format('create policy case_gate_%s on desk.%I as restrictive for %s to authenticated using (desk._conf_write_ok(ticket_id))', v_cmd, t.relname, v_cmd);
    end loop;
    n := n + 1;
  end loop;
  -- the ticket itself: reading is gated by can_see_ticket, changing and deleting need a seat on the case team;
  -- inserting is not gated (a new ticket is not yet routed; whoever creates a confidential ticket by hand is named on it)
  alter table desk.ticket enable row level security;
  drop policy if exists case_gate_select on desk.ticket;
  create policy case_gate_select on desk.ticket as restrictive for select to authenticated
    using (desk.can_see_ticket(org_id, confidential, team_id, assignee_id, id));
  drop policy if exists case_gate_update on desk.ticket;
  create policy case_gate_update on desk.ticket as restrictive for update to authenticated using (not confidential or desk._is_case_team(id));
  drop policy if exists case_gate_delete on desk.ticket;
  create policy case_gate_delete on desk.ticket as restrictive for delete to authenticated using (not confidential or desk._is_case_team(id));
  return n + 1;
end $$;

-- ------------------------------------------------------------ ticket guards and routing
-- Before insert: a ticket type with a workflow routes the ticket to it (and to its committee) and marks it confidential when the type or workflow is.
-- After insert: the first stage opens; whoever created a confidential ticket by hand is named on it (intake).
create or replace function desk._case_before_ticket() returns trigger language plpgsql security definer set search_path = '' as $$
declare ty desk.ticket_type; w desk.workflow;
begin
  if new.workflow_id is null and new.type_id is not null then
    select * into ty from desk.ticket_type where org_id = new.org_id and id = new.type_id;
    if ty.workflow_id is not null then
      select * into w from desk.workflow where id = ty.workflow_id and org_id = new.org_id and active;
      if w.id is not null then
        new.workflow_id := w.id;
        new.committee_id := coalesce(new.committee_id, w.default_committee_id);
        if w.confidential then new.confidential := true; end if;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function desk._case_after_ticket() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.confidential and new.created_by is not null and new.created_by = auth.uid() then
    insert into desk.case_member (org_id, ticket_id, user_id, capacity, added_by, reason)
    values (new.org_id, new.id, new.created_by, 'intake', new.created_by, 'Created the case')
    on conflict do nothing;
  end if;
  if new.workflow_id is not null and not exists (select 1 from desk.ticket_stage s where s.ticket_id = new.id) then
    perform desk._case_begin(new.id, new.workflow_id, new.committee_id);
  end if;
  return null;
end $$;

-- A confidential mark cannot be removed; the committee and workflow are changed only through the case functions.
-- Cases and confidential tickets are never hard-deleted by users (an organisation's own deletion still cascades).
create or replace function desk._case_guard_ticket() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if (old.confidential or old.workflow_id is not null) and pg_trigger_depth() <= 1 then
      raise exception 'A statutory or confidential case cannot be deleted';
    end if;
    return old;
  end if;
  if old.confidential and not new.confidential then raise exception 'A confidential case cannot be made ordinary'; end if;
  if (new.committee_id is distinct from old.committee_id or new.workflow_id is distinct from old.workflow_id)
     and (old.confidential or old.workflow_id is not null) and coalesce(current_setting('desk.case_internal', true), '') <> 'on' then
    raise exception 'The committee and workflow of a case change only through the case functions';
  end if;
  return new;
end $$;

drop trigger if exists zz_case_before on desk.ticket;
create trigger zz_case_before before insert on desk.ticket for each row execute function desk._case_before_ticket();
drop trigger if exists zz_case_after on desk.ticket;
create trigger zz_case_after after insert on desk.ticket for each row execute function desk._case_after_ticket();
drop trigger if exists zz_case_guard on desk.ticket;
create trigger zz_case_guard before update or delete on desk.ticket for each row execute function desk._case_guard_ticket();

-- ------------------------------------------------------------ case team functions
create or replace function desk._case_presiding(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not exists (select 1 from desk.committee_recusal r where r.ticket_id = p_ticket and r.user_id = auth.uid())
     and (exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = auth.uid() and c.removed_at is null and c.capacity = 'presiding')
       or exists (select 1 from desk.ticket t join desk.committee_member m on m.committee_id = t.committee_id and m.user_id = auth.uid() and m.active and m.role = 'chair'
                   where t.id = p_ticket and (m.term_to is null or m.term_to >= desk.today())))
$$;

-- Name a person on a case. Chair or presiding member only; a reason is always required and is logged.
create or replace function desk.case_member_add(p_ticket bigint, p_user uuid, p_capacity text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; v_is_admin boolean;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) then raise exception 'Case not found'; end if;
  if not desk._case_presiding(p_ticket) then raise exception 'Only the chair or presiding member can add people to this case'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'A reason of at least 10 characters is required'; end if;
  if p_capacity not in ('presiding', 'member', 'secretary', 'investigator', 'counsellor', 'observer', 'admin_added') then raise exception 'Unknown capacity'; end if;
  if not (exists (select 1 from desk.role_grant g where g.org_id = t.org_id and g.user_id = p_user)
       or exists (select 1 from desk.team x where x.org_id = t.org_id and x.user_id = p_user)
       or exists (select 1 from core.membership m where m.org_id = t.org_id and m.user_id = p_user and m.status = 'active')) then
    raise exception 'That person has no access to this help desk';
  end if;
  if exists (select 1 from desk.committee_recusal r where r.ticket_id = p_ticket and r.user_id = p_user) then raise exception 'That person has stepped back from this case'; end if;
  v_is_admin := exists (select 1 from core.membership m where m.org_id = t.org_id and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin'))
             or exists (select 1 from desk.role_grant g where g.org_id = t.org_id and g.user_id = p_user and g.role = 'desk_admin');
  insert into desk.case_member (org_id, ticket_id, user_id, capacity, added_by, reason)
  values (t.org_id, p_ticket, p_user, case when v_is_admin then 'admin_added' else p_capacity end, auth.uid(), btrim(p_reason))
  on conflict (ticket_id, user_id) where removed_at is null do update set capacity = excluded.capacity, reason = excluded.reason;
  perform desk._case_log(p_ticket, null, 'member_added', btrim(p_reason), jsonb_build_object('user', p_user, 'capacity', p_capacity, 'admin', v_is_admin));
  perform desk.access_event(t.org_id, 'add_case_member', 'ticket', p_ticket::text, coalesce(t.ref, '#' || t.number), btrim(p_reason), jsonb_build_object('user', p_user, 'admin', v_is_admin));
  perform desk._case_notify(t.org_id, p_user, p_ticket, 'case_member_added');
end $$;

create or replace function desk.case_member_remove(p_ticket bigint, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) then raise exception 'Case not found'; end if;
  if not desk._case_presiding(p_ticket) then raise exception 'Only the chair or presiding member can remove people from this case'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required'; end if;
  update desk.case_member set removed_at = now(), removed_by = auth.uid() where ticket_id = p_ticket and user_id = p_user and removed_at is null;
  if not found then raise exception 'That person is not named on this case'; end if;
  perform desk._case_log(p_ticket, null, 'member_removed', btrim(p_reason), jsonb_build_object('user', p_user));
end $$;

-- A member steps back (conflict of interest): named access ends and the committee path is closed for them on this case.
create or replace function desk.case_recuse(p_ticket bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) then raise exception 'Case not found'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required'; end if;
  insert into desk.committee_recusal (org_id, ticket_id, user_id, reason) values (t.org_id, p_ticket, auth.uid(), btrim(p_reason)) on conflict do nothing;
  update desk.case_member set removed_at = now(), removed_by = auth.uid() where ticket_id = p_ticket and user_id = auth.uid() and removed_at is null;
  perform desk._case_log(p_ticket, null, 'recused', btrim(p_reason), jsonb_build_object('user', auth.uid()));
end $$;

create or replace function desk.case_members(p_ticket bigint)
returns table (user_id uuid, email text, capacity text, reason text, added_at timestamptz, removed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.user_id, u.email::text, c.capacity, c.reason, c.created_at, c.removed_at
    from desk.case_member c join auth.users u on u.id = c.user_id
   where c.ticket_id = p_ticket and desk._ticket_visible(p_ticket) order by c.created_at
$$;

-- A confidential ticket that has no committee yet is visible to nobody; a desk admin routes it without seeing it.
create or replace function desk.case_route(p_ticket bigint, p_committee bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or desk.role(t.org_id) is distinct from 'admin' then raise exception 'Case not found'; end if;
  if t.committee_id is not null then raise exception 'This case is already routed'; end if;
  if not exists (select 1 from desk.committee c where c.id = p_committee and c.org_id = t.org_id and c.active) then raise exception 'Committee not found'; end if;
  perform set_config('desk.case_internal', 'on', true);
  update desk.ticket set committee_id = p_committee where id = p_ticket;
  perform set_config('desk.case_internal', '', true);
  perform desk._case_log(p_ticket, null, 'routed', null, jsonb_build_object('committee', p_committee));
end $$;

-- Counts only: how many confidential cases the caller cannot see, and how many are not yet routed.
create or replace function desk.hidden_case_counts(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when desk.role(p_org) is null then null else jsonb_build_object(
    'hidden', (select count(*) from desk.ticket t where t.org_id = p_org and t.confidential and t.status <> 'closed'
                 and not desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)),
    'unrouted', (select count(*) from desk.ticket t where t.org_id = p_org and t.confidential and t.committee_id is null and t.status <> 'closed')) end
$$;

-- Platform owner only: a reason opens one hour of read-only access to one confidential ticket. Logged; desk admins can read the log.
create or replace function desk.break_glass(p_ticket bigint, p_reason text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; v_exp timestamptz;
begin
  if not desk.is_platform_owner() then raise exception 'Not allowed'; end if;
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null then raise exception 'Case not found'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 15 then raise exception 'A reason of at least 15 characters is required'; end if;
  insert into desk.break_glass (org_id, ticket_id, user_id, reason) values (t.org_id, p_ticket, auth.uid(), btrim(p_reason)) returning expires_at into v_exp;
  perform desk._case_log(p_ticket, null, 'break_glass', btrim(p_reason), jsonb_build_object('until', v_exp));
  perform desk.access_event(t.org_id, 'break_glass', 'ticket', p_ticket::text, coalesce(t.ref, '#' || t.number), btrim(p_reason), jsonb_build_object('until', v_exp));
  return v_exp;
end $$;

-- May this person write on the case? The case team, except observers.
create or replace function desk._case_observer_only(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = auth.uid() and c.removed_at is null and c.capacity = 'observer')
     and not exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = auth.uid() and c.removed_at is null and c.capacity <> 'observer')
     and not exists (select 1 from desk.ticket t join desk.committee_member m on m.committee_id = t.committee_id and m.user_id = auth.uid() and m.active
                      where t.id = p_ticket and m.role in ('chair', 'member', 'secretary', 'ombudsperson'))
$$;

create or replace function desk._can_post(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk._is_case_team(p_ticket) and not desk._case_observer_only(p_ticket)
$$;
-- A note or a formal notice on a case, by someone on the case team who has no general "work on tickets" access
-- (committee members and the ombudsperson). Uses package B's message writer. A formal notice is shown to the requester.
create or replace function desk.case_post(p_ticket bigint, p_body text, p_internal boolean default true, p_formal boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) or not desk._can_post(p_ticket) then raise exception 'Case not found'; end if;
  return desk._post(t, p_body, coalesce(p_internal, true), coalesce(p_formal, false), '{}');
end $$;

-- The case team reads all messages (including internal notes) and attachments of its case, even without general ticket-work access.
drop policy if exists case_message_read on desk.message;
create policy case_message_read on desk.message for select to authenticated using (desk._is_case_team(ticket_id));
drop policy if exists case_attachment_read on desk.attachment;
create policy case_attachment_read on desk.attachment for select to authenticated using (desk._is_case_team(ticket_id));

-- ------------------------------------------------------------ case file (print / PDF) and retention
-- Everything on one case for the printable case file. Logged. The caller must be able to see the case and be able to work (not a viewer).
create or replace function desk.case_file(p_ticket bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; r jsonb; v_att jsonb := '[]'::jsonb;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) or not desk.has_role(t.org_id, 'viewer') then raise exception 'Case not found'; end if;
  if to_regclass('desk.attachment') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(a) - ''r2_key'' order by a.id), ''[]''::jsonb) from desk.attachment a where a.ticket_id = $1' into v_att using p_ticket;
  end if;
  r := jsonb_build_object(
    'ticket', jsonb_build_object('id', t.id, 'number', t.number, 'subject', t.subject, 'description', t.description, 'status', t.status, 'priority', t.priority,
              'requester_name', t.requester_name, 'requester_email', t.requester_email, 'requester_phone', t.requester_phone,
              'created_at', t.created_at, 'closed_at', t.closed_at, 'confidential', t.confidential),
    'workflow', (select w.name from desk.workflow w where w.id = t.workflow_id),
    'committee', (select c.name from desk.committee c where c.id = t.committee_id),
    'stages', (select coalesce(jsonb_agg(to_jsonb(s) - 'org_id' - 'step_id' order by s.seq), '[]'::jsonb) from desk.ticket_stage s where s.ticket_id = p_ticket),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) - 'org_id' order by e.id), '[]'::jsonb) from desk.case_event e where e.ticket_id = p_ticket),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'capacity', c.capacity, 'reason', c.reason, 'added_at', c.created_at, 'removed_at', c.removed_at) order by c.created_at), '[]'::jsonb)
                  from desk.case_member c join auth.users u on u.id = c.user_id where c.ticket_id = p_ticket),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('author', m.author_name, 'kind', m.author_kind, 'internal', m.internal, 'body', m.body, 'at', m.created_at) order by m.id), '[]'::jsonb)
                  from desk.message m where m.ticket_id = p_ticket),
    'attachments', v_att);
  perform desk._case_log(p_ticket, null, 'exported', null, '{}'::jsonb);
  perform desk.access_event(t.org_id, 'export', 'case_file', p_ticket::text, coalesce(t.ref, '#' || t.number), null, null);
  return r;
end $$;

-- Nightly: statutory and confidential cases closed longer ago than the organisation's retention (default 5 years) are redacted, never deleted.
-- Personal text is blanked; the case shape (dates, stages, outcomes) stays for the annual report.
create or replace function desk.retention_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int := 0; r record; v_msg boolean;
begin
  perform set_config('desk.redacting', 'on', true);
  perform set_config('desk.quiet', 'on', true);
  v_msg := exists (select 1 from pg_trigger g where g.tgrelid = 'desk.message'::regclass and g.tgname = 'message_rules' and not g.tgisinternal);
  for r in select t.id, t.org_id from desk.ticket t left join desk.case_setting s on s.org_id = t.org_id
            where (t.confidential or t.workflow_id is not null) and t.status = 'closed' and t.redacted_at is null
              and t.closed_at < now() - make_interval(years => coalesce(s.retention_years, 5)) order by t.closed_at limit 200 loop
    if v_msg then execute 'alter table desk.message disable trigger message_rules'; end if;
    update desk.message set body = '[Redacted]' where ticket_id = r.id and body <> '[Redacted]';
    if v_msg then execute 'alter table desk.message enable trigger message_rules'; end if;
    update desk.ticket_stage set reasons = '[Redacted]' where ticket_id = r.id and reasons is not null;
    update desk.case_event set reason = null, detail = detail - 'signature' where ticket_id = r.id;
    update desk.ticket set subject = '[Redacted]', description = '[Redacted]', requester_name = 'Redacted', requester_email = null, requester_phone = null,
           answers = '{}'::jsonb, requester_person_ref = null, redacted_at = now()
     where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('desk.redacting', '', true);
  perform set_config('desk.quiet', '', true);
  return n;
end $$;

-- ------------------------------------------------------------ row security for the new tables
alter table desk.case_member enable row level security;
alter table desk.break_glass enable row level security;
drop policy if exists case_member_read on desk.case_member;
create policy case_member_read on desk.case_member for select to authenticated using (desk.role(org_id) is not null and desk._ticket_visible(ticket_id));
drop policy if exists break_glass_read on desk.break_glass;
create policy break_glass_read on desk.break_glass for select to authenticated using (desk.has_role(org_id, 'desk_admin') or desk.has_role(org_id, 'owner'));

revoke all on desk.case_member, desk.break_glass from public, anon;
grant select on desk.case_member, desk.break_glass to authenticated;
grant all on desk.case_member, desk.break_glass to service_role;

revoke all on function desk._is_case_team(bigint), desk._conf_ok(bigint), desk._conf_write_ok(bigint), desk.cover_ticket_tables(), desk._case_before_ticket(), desk._case_after_ticket(),
  desk._case_guard_ticket(), desk._case_presiding(bigint), desk._can_post(bigint), desk._case_observer_only(bigint), desk.retention_sweep() from public, anon, authenticated;
grant execute on function desk._is_case_team(bigint), desk._conf_ok(bigint), desk._conf_write_ok(bigint) to authenticated;   -- called by row policies and can_see_ticket
grant execute on function desk.retention_sweep(), desk.cover_ticket_tables() to service_role;
revoke all on function desk.case_member_add(bigint, uuid, text, text), desk.case_member_remove(bigint, uuid, text), desk.case_recuse(bigint, text), desk.case_members(bigint),
  desk.case_route(bigint, bigint), desk.hidden_case_counts(uuid), desk.break_glass(bigint, text), desk.case_file(bigint), desk.case_post(bigint, text, boolean, boolean) from public, anon;
grant execute on function desk.case_member_add(bigint, uuid, text, text), desk.case_member_remove(bigint, uuid, text), desk.case_recuse(bigint, text), desk.case_members(bigint),
  desk.case_route(bigint, bigint), desk.hidden_case_counts(uuid), desk.break_glass(bigint, text), desk.case_file(bigint), desk.case_post(bigint, text, boolean, boolean) to authenticated;

-- A table with a ticket_id column created later by another package is covered at once (when the database allows an event trigger,
-- as A's audit trail does). Otherwise that package must end its migration with: revoke all on function desk._autocover() from public, anon, authenticated;
select desk.cover_ticket_tables();
create or replace function desk._autocover() returns event_trigger language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'desk' loop
    if exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'ticket_id' and not a.attisdropped) then
      perform desk.cover_ticket_tables();
      exit;
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'desk_autocover') then
    create event trigger desk_autocover on ddl_command_end when tag in ('CREATE TABLE') execute function desk._autocover();
  end if;
exception when others then
  raise notice 'event trigger not created (%): later migrations must end with select desk.cover_ticket_tables()', sqlerrm;
end $e$;

revoke all on function desk._autocover() from public, anon, authenticated;
select desk.cover_ticket_tables();

notify pgrst, 'reload schema';
commit;
