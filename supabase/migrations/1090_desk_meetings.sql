-- Eternity Desk: committee meetings (1090). Meetings of the committees from 0353: date, time, place or link, agenda items in
-- order, attendance and quorum, minutes and a decision per item, approval by the chair (then locked) and recorded corrections.
-- Actions from a meeting are Desk tasks: see 1091. Additive and idempotent. No seed data.
--
-- Who may do what (the database is the judge):
--   see a meeting        the committee's active members who have a Desk sign-in; for a committee that is not confidential, desk
--                        admins and the owner as well (the office). Nobody else, and never a student or parent account.
--   call and write up    the committee's chair or secretary; desk admins for a committee that is not confidential
--   approve the minutes  the chair of the committee
--   confidential         committees marked so, and always the Internal Complaints, anti-ragging and SC/ST committees. A meeting
--                        remembers it was confidential even if the committee is changed later.
-- Meetings are kept out of the Desk audit trail and (when confidential) out of the full data export, so the office cannot read
-- them there.
begin;

alter table desk.committee add column if not exists confidential boolean not null default false;

create table if not exists desk.meeting (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  committee_id     bigint not null,
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  held_on          date not null,
  starts_at        time not null,
  place            text check (place is null or char_length(place) <= 200),
  link             text check (link is null or (char_length(link) <= 500 and link ~* '^https?://[^[:space:]]+$')),
  confidential     boolean not null default false,
  quorum           integer not null,
  cancelled_at     timestamptz,
  cancel_reason    text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  attendance_at    timestamptz,
  approved_at      timestamptz,
  approved_by      uuid,
  approved_by_name text,
  created_by       uuid,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, committee_id) references desk.committee (org_id, id) on delete cascade
);
create index if not exists meeting_org_date on desk.meeting (org_id, held_on desc);
create index if not exists meeting_committee on desk.meeting (committee_id, held_on desc);

create table if not exists desk.meeting_item (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  meeting_id bigint not null,
  ord        integer not null,
  title      text not null check (char_length(btrim(title)) between 1 and 300),
  minutes    text check (minutes is null or char_length(minutes) <= 8000),
  decision   text check (decision is null or char_length(decision) <= 2000),
  unique (org_id, id),
  foreign key (org_id, meeting_id) references desk.meeting (org_id, id) on delete cascade
);
create index if not exists meeting_item_meeting on desk.meeting_item (meeting_id, ord);

-- who was called to the meeting (the committee as it stood), and whether they came
create table if not exists desk.meeting_person (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  meeting_id bigint not null,
  member_id  bigint,
  user_id    uuid,
  name       text not null,
  role       text not null,
  present    boolean not null default false,
  foreign key (org_id, meeting_id) references desk.meeting (org_id, id) on delete cascade
);
create index if not exists meeting_person_meeting on desk.meeting_person (meeting_id);

create table if not exists desk.meeting_correction (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  meeting_id bigint not null,
  item_id    bigint,
  body       text not null check (char_length(btrim(body)) between 5 and 4000),
  made_by    uuid,
  made_by_name text not null,
  made_at    timestamptz not null default now(),
  foreign key (org_id, meeting_id) references desk.meeting (org_id, id) on delete cascade,
  foreign key (org_id, item_id) references desk.meeting_item (org_id, id) on delete cascade
);
create index if not exists meeting_correction_meeting on desk.meeting_correction (meeting_id, id);

alter table desk.notification add column if not exists meeting_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'notification_meeting_fk') then
    alter table desk.notification add constraint notification_meeting_fk foreign key (meeting_id) references desk.meeting (id) on delete cascade;
  end if;
end $$;

-- ============================================================ locked once approved; corrections only added
create or replace function desk._mtg_lock() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_meeting bigint; v_at timestamptz;
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'meeting' then
    v_at := old.approved_at;
  else
    v_meeting := (to_jsonb(case when tg_op = 'DELETE' then old else new end) ->> 'meeting_id')::bigint;
    select m.approved_at into v_at from desk.meeting m where m.id = v_meeting;
  end if;
  if v_at is not null then raise exception 'These minutes are approved and locked. Record a correction instead'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists mtg_lock on desk.meeting;
create trigger mtg_lock before update or delete on desk.meeting for each row execute function desk._mtg_lock();
drop trigger if exists mtg_lock on desk.meeting_item;
create trigger mtg_lock before insert or update or delete on desk.meeting_item for each row execute function desk._mtg_lock();
drop trigger if exists mtg_lock on desk.meeting_person;
create trigger mtg_lock before insert or update or delete on desk.meeting_person for each row execute function desk._mtg_lock();

create or replace function desk._mtg_correction_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Corrections cannot be changed or removed';
end $$;
drop trigger if exists mtg_correction_guard on desk.meeting_correction;
create trigger mtg_correction_guard before update or delete on desk.meeting_correction for each row execute function desk._mtg_correction_guard();

-- ============================================================ who may see and write
-- a student or parent account (and not also staff): they use CampusTwin only and never see anything here
create or replace function desk._mtg_learner(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.person_membership p where p.user_id = p_user and p.role in ('student', 'guardian'))
     and not exists (select 1 from public.person_membership p where p.user_id = p_user and p.role = 'staff')
     and not exists (select 1 from core.membership m where m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin'))
     and not exists (select 1 from desk.role_grant g where g.user_id = p_user and g.role in ('desk_admin', 'team_lead', 'agent'))
$$;

create or replace function desk._mtg_member(p_committee bigint, p_user uuid, p_roles text[] default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.committee_member c where c.committee_id = p_committee and c.user_id = p_user and c.active
                   and (c.term_to is null or c.term_to >= desk.today()) and (p_roles is null or c.role = any (p_roles)))
     and not desk._mtg_learner(p_user)
$$;

create or replace function desk._mtg_committee_conf(p_committee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.confidential or c.kind in ('icc', 'anti_ragging', 'sc_st_cell') from desk.committee c where c.id = p_committee), true)
$$;

create or replace function desk._mtg_see_committee(p_org uuid, p_committee bigint, p_conf boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.has_role(p_org, 'viewer') and not desk._mtg_learner(auth.uid())
     and (desk._mtg_member(p_committee, auth.uid()) or (not p_conf and desk.has_role(p_org, 'desk_admin')))
$$;

create or replace function desk._mtg_manages(p_org uuid, p_committee bigint, p_conf boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.has_role(p_org, 'viewer') and not desk._mtg_learner(auth.uid())
     and (desk._mtg_member(p_committee, auth.uid(), array['chair', 'secretary']) or (not p_conf and desk.has_role(p_org, 'desk_admin')))
$$;

create or replace function desk._mtg_see(p_meeting bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.meeting m where m.id = p_meeting
                   and desk._mtg_see_committee(m.org_id, m.committee_id, m.confidential or desk._mtg_committee_conf(m.committee_id)))
$$;

create or replace function desk._mtg_manage(p_meeting bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.meeting m where m.id = p_meeting
                   and desk._mtg_manages(m.org_id, m.committee_id, m.confidential or desk._mtg_committee_conf(m.committee_id)))
$$;

-- the meeting, locked, if the caller may write it up. p_open: it must still be open (not approved, not cancelled).
create or replace function desk._mtg_get(p_meeting bigint, p_open boolean default true) returns desk.meeting
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting;
begin
  select * into m from desk.meeting where id = p_meeting for update;
  if m.id is null or not desk._mtg_see(p_meeting) then raise exception 'Meeting not found'; end if;
  if not desk._mtg_manage(p_meeting) then raise exception 'Only the chair, the secretary or the office can change this meeting'; end if;
  if p_open and m.approved_at is not null then raise exception 'These minutes are approved and locked. Record a correction instead'; end if;
  if p_open and m.cancelled_at is not null then raise exception 'This meeting was cancelled'; end if;
  return m;
end $$;

-- ============================================================ row security (read only; writes use the functions)
alter table desk.meeting            enable row level security;
alter table desk.meeting_item       enable row level security;
alter table desk.meeting_person     enable row level security;
alter table desk.meeting_correction enable row level security;

drop policy if exists meeting_read on desk.meeting;
create policy meeting_read on desk.meeting for select to authenticated using (desk._mtg_see(id));
drop policy if exists meeting_item_read on desk.meeting_item;
create policy meeting_item_read on desk.meeting_item for select to authenticated using (desk._mtg_see(meeting_id));
drop policy if exists meeting_person_read on desk.meeting_person;
create policy meeting_person_read on desk.meeting_person for select to authenticated using (desk._mtg_see(meeting_id));
drop policy if exists meeting_correction_read on desk.meeting_correction;
create policy meeting_correction_read on desk.meeting_correction for select to authenticated using (desk._mtg_see(meeting_id));
do $$ declare t text; begin
  foreach t in array array['meeting', 'meeting_item', 'meeting_person', 'meeting_correction'] loop
    execute format('drop policy if exists device_block on desk.%I', t);
    execute format('create policy device_block on desk.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on desk.%I from public, anon, authenticated', t);
    execute format('grant select on desk.%I to authenticated', t);
    execute format('grant select, insert, update, delete on desk.%I to service_role', t);
  end loop;
end $$;

-- the audit trail is read by desk admins who may not be on the committee: meetings are not written to it
create or replace function desk.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb; v_id text;
begin
  if current_setting('desk.quiet', true) = 'on' then return null; end if;
  if tg_table_name like 'meeting%' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(desk._mask(jsonb_build_object(k, o -> k)) -> k, desk._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  v_id := coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id');
  perform desk._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, v_id,
    coalesce(r ->> 'name', r ->> 'ref', r ->> 'number', r ->> 'code', r ->> 'role', r ->> 'kind'),
    case when tg_op <> 'INSERT' then desk._mask(o) end, case when tg_op <> 'DELETE' then desk._mask(n) end, v_diff, null);
  return null;
end $function$;

-- ============================================================ writing
create or replace function desk._mtg_notify(p_meeting bigint, p_kind text) returns void
language sql security definer set search_path = '' as $$
  insert into desk.notification (org_id, user_id, meeting_id, kind)
  select distinct m.org_id, p.user_id, m.id, p_kind
    from desk.meeting m join desk.meeting_person p on p.meeting_id = m.id
   where m.id = p_meeting and p.user_id is not null and p.user_id is distinct from auth.uid()
     and desk._mtg_member(m.committee_id, p.user_id)
     and not exists (select 1 from desk.notification n where n.user_id = p.user_id and n.meeting_id = m.id and n.kind = p_kind and n.read_at is null)
$$;

-- the people called: the committee's members on the day, one line a person. Stops changing once attendance is taken.
create or replace function desk._mtg_sync(p_meeting bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting;
begin
  select * into m from desk.meeting where id = p_meeting;
  if m.attendance_at is not null or m.approved_at is not null then return; end if;
  delete from desk.meeting_person where meeting_id = m.id;
  insert into desk.meeting_person (org_id, meeting_id, member_id, user_id, name, role)
  select m.org_id, m.id, x.id, x.user_id, x.name, x.role from (
    select distinct on (coalesce(c.user_id::text, c.id::text)) c.id, c.user_id, c.name, c.role
      from desk.committee_member c
     where c.committee_id = m.committee_id and c.active and (c.term_to is null or c.term_to >= m.held_on) and (c.term_from is null or c.term_from <= m.held_on)
     order by coalesce(c.user_id::text, c.id::text), array_position(array['chair', 'secretary', 'member', 'ombudsperson', 'external'], c.role)) x
   order by array_position(array['chair', 'secretary', 'member', 'ombudsperson', 'external'], x.role), x.name;
end $$;

-- p_in: committee_id (new only), title, held_on, starts_at, place, link, items [agenda lines] (new only)
create or replace function desk.meeting_save(p_org uuid, p_meeting bigint, p_in jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  m desk.meeting; c desk.committee; v_title text := btrim(coalesce(p_in ->> 'title', ''));
  v_day date := nullif(p_in ->> 'held_on', '')::date; v_time time := nullif(p_in ->> 'starts_at', '')::time;
  v_place text := nullif(btrim(coalesce(p_in ->> 'place', '')), ''); v_link text := nullif(btrim(coalesce(p_in ->> 'link', '')), '');
  i text; n integer := 0; v_moved boolean;
begin
  if char_length(v_title) not between 1 and 200 then raise exception 'Give the meeting a title (up to 200 characters)'; end if;
  if v_day is null or v_time is null then raise exception 'Give the date and time'; end if;
  if v_place is null and v_link is null then raise exception 'Give a place or a link'; end if;
  if v_link is not null and v_link !~* '^https?://[^[:space:]]+$' then raise exception 'The link must start with http:// or https://'; end if;
  if p_meeting is null then
    select * into c from desk.committee where id = nullif(p_in ->> 'committee_id', '')::bigint and org_id = p_org and active;
    if c.id is null or not desk._mtg_manages(p_org, c.id, desk._mtg_committee_conf(c.id)) then
      raise exception 'Only the chair, the secretary or the office can call a meeting of this committee';
    end if;
    insert into desk.meeting (org_id, committee_id, title, held_on, starts_at, place, link, confidential, quorum, created_by, created_by_name)
    values (p_org, c.id, v_title, v_day, v_time, v_place, v_link, desk._mtg_committee_conf(c.id), c.quorum, auth.uid(), desk._person_name(auth.uid()))
    returning * into m;
    for i in select x from jsonb_array_elements_text(coalesce(p_in -> 'items', '[]'::jsonb)) x loop
      if btrim(i) <> '' then n := n + 1; insert into desk.meeting_item (org_id, meeting_id, ord, title) values (p_org, m.id, n, left(btrim(i), 300)); end if;
    end loop;
    if n = 0 then raise exception 'Add at least one agenda item'; end if;
    perform desk._mtg_sync(m.id);
    perform desk._mtg_notify(m.id, 'meeting_called');
  else
    m := desk._mtg_get(p_meeting);
    if m.org_id <> p_org then raise exception 'Meeting not found'; end if;
    v_moved := (m.held_on, m.starts_at, m.place, m.link) is distinct from (v_day, v_time, v_place, v_link);
    update desk.meeting set title = v_title, held_on = v_day, starts_at = v_time, place = v_place, link = v_link where id = m.id;
    perform desk._mtg_sync(m.id);
    if v_moved then perform desk._mtg_notify(m.id, 'meeting_changed'); end if;
  end if;
  return m.id;
end $$;

create or replace function desk.meeting_cancel(p_meeting bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting := desk._mtg_get(p_meeting);
begin
  if m.attendance_at is not null then raise exception 'Attendance is already recorded, so this meeting was held'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'Say why it is cancelled'; end if;
  update desk.meeting set cancelled_at = now(), cancel_reason = btrim(p_reason) where id = m.id;
  perform desk._mtg_notify(m.id, 'meeting_cancelled');
end $$;

-- add an agenda item at the end, or move one up (-1) or down (1), or remove one with nothing recorded against it
create or replace function desk.meeting_item_add(p_meeting bigint, p_title text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting := desk._mtg_get(p_meeting); v bigint;
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 300 then raise exception 'Write the agenda item (up to 300 characters)'; end if;
  insert into desk.meeting_item (org_id, meeting_id, ord, title)
  values (m.org_id, m.id, coalesce((select max(i.ord) from desk.meeting_item i where i.meeting_id = m.id), 0) + 1, btrim(p_title)) returning id into v;
  return v;
end $$;

create or replace function desk.meeting_item_move(p_item bigint, p_by integer) returns void
language plpgsql security definer set search_path = '' as $$
declare i desk.meeting_item; o desk.meeting_item;
begin
  select * into i from desk.meeting_item where id = p_item;
  if i.id is null then raise exception 'Meeting not found'; end if;
  perform desk._mtg_get(i.meeting_id);
  select * into o from desk.meeting_item x where x.meeting_id = i.meeting_id and (case when p_by < 0 then x.ord < i.ord else x.ord > i.ord end)
   order by case when p_by < 0 then -x.ord else x.ord end limit 1;
  if o.id is null then return; end if;
  update desk.meeting_item set ord = o.ord where id = i.id;
  update desk.meeting_item set ord = i.ord where id = o.id;
end $$;

create or replace function desk.meeting_item_remove(p_item bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare i desk.meeting_item; v_used boolean;
begin
  select * into i from desk.meeting_item where id = p_item;
  if i.id is null then raise exception 'Meeting not found'; end if;
  perform desk._mtg_get(i.meeting_id);
  if i.minutes is not null or i.decision is not null then raise exception 'This item has minutes; clear them first'; end if;
  -- tasks arrive in 1091; the column is looked up so this file also runs alone
  execute 'select exists (select 1 from desk.task where meeting_item_id = $1)' into v_used using i.id;
  if v_used then raise exception 'This item has actions; remove them first'; end if;
  delete from desk.meeting_item where id = i.id;
end $$;

create or replace function desk.meeting_attendance(p_meeting bigint, p_present bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting := desk._mtg_get(p_meeting);
begin
  if m.held_on > desk.today() then raise exception 'Attendance is recorded on or after the day of the meeting'; end if;
  perform desk._mtg_sync(m.id);
  update desk.meeting_person set present = id = any (coalesce(p_present, '{}')) where meeting_id = m.id;
  update desk.meeting set attendance_at = now() where id = m.id;
end $$;

create or replace function desk.meeting_minute(p_item bigint, p_minutes text, p_decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare i desk.meeting_item;
begin
  select * into i from desk.meeting_item where id = p_item;
  if i.id is null then raise exception 'Meeting not found'; end if;
  perform desk._mtg_get(i.meeting_id);
  update desk.meeting_item set minutes = nullif(btrim(coalesce(p_minutes, '')), ''), decision = nullif(btrim(coalesce(p_decision, '')), '') where id = i.id;
end $$;

create or replace function desk.meeting_approve(p_meeting bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting;
begin
  select * into m from desk.meeting where id = p_meeting for update;
  if m.id is null or not desk._mtg_see(p_meeting) then raise exception 'Meeting not found'; end if;
  if not (desk.has_role(m.org_id, 'viewer') and desk._mtg_member(m.committee_id, auth.uid(), array['chair'])) then raise exception 'Only the chair approves the minutes'; end if;
  if m.approved_at is not null then raise exception 'These minutes are already approved'; end if;
  if m.cancelled_at is not null then raise exception 'This meeting was cancelled'; end if;
  if m.attendance_at is null then raise exception 'Record the attendance first'; end if;
  if not exists (select 1 from desk.meeting_item i where i.meeting_id = m.id)
     or exists (select 1 from desk.meeting_item i where i.meeting_id = m.id and i.minutes is null and i.decision is null) then
    raise exception 'Every agenda item needs minutes or a decision first';
  end if;
  update desk.meeting set approved_at = now(), approved_by = auth.uid(), approved_by_name = desk._person_name(auth.uid()) where id = m.id;
  perform desk._mtg_notify(m.id, 'meeting_minutes');
end $$;

create or replace function desk.meeting_correct(p_meeting bigint, p_item bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting := desk._mtg_get(p_meeting, false); v bigint;
begin
  if m.approved_at is null then raise exception 'These minutes are not approved yet: change them directly'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 5 and 4000 then raise exception 'Write the correction (5 to 4000 characters)'; end if;
  if p_item is not null and not exists (select 1 from desk.meeting_item i where i.id = p_item and i.meeting_id = m.id) then raise exception 'That agenda item is not of this meeting'; end if;
  insert into desk.meeting_correction (org_id, meeting_id, item_id, body, made_by, made_by_name)
  values (m.org_id, m.id, p_item, btrim(p_body), auth.uid(), desk._person_name(auth.uid())) returning id into v;
  return v;
end $$;

-- ============================================================ reading
-- committees the caller sees meetings of, and whether they may call one
create or replace function desk.meeting_committees(p_org uuid)
returns table (id bigint, name text, confidential boolean, can_call boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, desk._mtg_committee_conf(c.id), desk._mtg_manages(p_org, c.id, desk._mtg_committee_conf(c.id))
    from desk.committee c
   where c.org_id = p_org and c.active and desk._mtg_see_committee(p_org, c.id, desk._mtg_committee_conf(c.id))
   order by c.name
$$;

-- people a desk admin may put on a committee: everyone with access to this help desk, never a student or parent
create or replace function desk.committee_people(p_org uuid)
returns table (user_id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from auth.users u
   where desk.has_role(p_org, 'desk_admin') and not desk._mtg_learner(u.id)
     and u.id in (select g.user_id from desk.role_grant g where g.org_id = p_org
                  union select t.user_id from desk.team t where t.org_id = p_org
                  union select m.user_id from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin'))
   order by u.email
$$;

-- ============================================================ grants
revoke all on function desk._mtg_lock(), desk._mtg_correction_guard(), desk._mtg_learner(uuid), desk._mtg_member(bigint, uuid, text[]), desk._mtg_committee_conf(bigint),
  desk._mtg_see_committee(uuid, bigint, boolean), desk._mtg_manages(uuid, bigint, boolean), desk._mtg_manage(bigint), desk._mtg_get(bigint, boolean),
  desk._mtg_notify(bigint, text), desk._mtg_sync(bigint) from public, anon, authenticated;
revoke all on function desk._mtg_see(bigint) from public, anon;
grant execute on function desk._mtg_see(bigint) to authenticated;
revoke all on function desk.meeting_save(uuid, bigint, jsonb), desk.meeting_cancel(bigint, text), desk.meeting_item_add(bigint, text), desk.meeting_item_move(bigint, integer),
  desk.meeting_item_remove(bigint), desk.meeting_attendance(bigint, bigint[]), desk.meeting_minute(bigint, text, text), desk.meeting_approve(bigint),
  desk.meeting_correct(bigint, bigint, text), desk.meeting_committees(uuid), desk.committee_people(uuid) from public, anon;
grant execute on function desk.meeting_save(uuid, bigint, jsonb), desk.meeting_cancel(bigint, text), desk.meeting_item_add(bigint, text), desk.meeting_item_move(bigint, integer),
  desk.meeting_item_remove(bigint), desk.meeting_attendance(bigint, bigint[]), desk.meeting_minute(bigint, text, text), desk.meeting_approve(bigint),
  desk.meeting_correct(bigint, bigint, text), desk.meeting_committees(uuid), desk.committee_people(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
