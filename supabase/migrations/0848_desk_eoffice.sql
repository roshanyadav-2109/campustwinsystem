-- Eternity Desk: E-office file movement (0848). Files that move between officers with signed notings and a full trail.
-- Idempotent. Needs 0346 (roles, audit), 0347 (write guard), 0349 (tickets), 0351 (notifications).
--
--   desk.eo_setting    one row per organisation: file number prefix, days a file may stay with one person before it is overdue
--   desk.eo_counter    the running number per organisation and year (internal)
--   desk.eo_position   named posts (Registrar, Dean Academics) with a current holder; files can be sent to a post
--   desk.eo_file       the file: number PREFIX/YEAR/0001, subject, category, priority, confidential, optional request, who holds it
--   desk.eo_note       notings, append-only, each signed with name, position and time
--   desk.eo_link       correspondence as LINKS only (no uploads here; where files are stored is the owner's decision), append-only
--   desk.eo_move       the movement trail: every stay of the file with one person, who sent it, the action asked, time held, decision
--
-- Who may do what (the database is the judge):
--   read normal files        owner, desk admin, team lead, agent and viewer
--   read confidential files  only people in the trail (made it, sent it, was sent it) and desk admins; a desk admin who is not in
--                            the trail is written to the access log when they open it
--   create, note, forward    owner, desk admin, team lead, agent, and only while they HOLD the file
--   close, return, decide    the holder; reopen: desk admin; archive: desk admin or the person who closed or made it
--   positions, settings      desk admin
-- Writes go through the functions below; the tables are read-only for signed-in users (row security).
-- No seed data.
begin;

-- ============================================================ 1. tables
create table if not exists desk.eo_setting (
  org_id      uuid primary key references core.organisation(id) on delete cascade,
  file_prefix text not null default 'FILE' check (file_prefix ~ '^[A-Za-z0-9/-]{1,12}$'),
  sla_days    integer not null default 7 check (sla_days between 1 and 365),
  updated_at  timestamptz not null default now()
);

create table if not exists desk.eo_counter (
  org_id uuid not null references core.organisation(id) on delete cascade,
  year   integer not null,
  last   integer not null default 0,
  primary key (org_id, year)
);

create table if not exists desk.eo_position (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  holder      uuid references auth.users(id) on delete set null,
  holder_name text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
create index if not exists eo_position_holder on desk.eo_position (holder) where holder is not null;

create table if not exists desk.eo_file (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  file_no             text not null,
  subject             text not null check (char_length(btrim(subject)) between 3 and 250),
  category            text check (category is null or char_length(category) <= 80),
  priority            text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  confidential        boolean not null default false,
  ticket_id           bigint,
  status              text not null default 'open' check (status in ('open', 'closed')),
  with_user           uuid references auth.users(id) on delete set null,
  with_name           text,
  with_position       text,
  since               timestamptz not null default now(),         -- when the current holder received it
  overdue_notified_at timestamptz,
  created_by          uuid references auth.users(id) on delete set null,
  created_by_name     text,
  created_at          timestamptz not null default now(),
  closed_at           timestamptz,
  closed_by           uuid references auth.users(id) on delete set null,
  closed_by_name      text,
  decision            text check (decision is null or decision in ('approved', 'rejected', 'disposed')),
  closing_remarks     text check (closing_remarks is null or char_length(closing_remarks) <= 2000),
  archived_at         timestamptz,
  unique (org_id, file_no),
  unique (org_id, id),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete set null (ticket_id),
  check ((status = 'closed') = (closed_at is not null))
);
create index if not exists eo_file_holder on desk.eo_file (org_id, with_user) where status = 'open';
create index if not exists eo_file_status on desk.eo_file (org_id, status, created_at desc);
create index if not exists eo_file_ticket on desk.eo_file (ticket_id) where ticket_id is not null;

create table if not exists desk.eo_note (
  id              bigint generated always as identity primary key,
  org_id          uuid not null,
  file_id         bigint not null,
  kind            text not null default 'note' check (kind in ('note', 'decision', 'system')),
  author          uuid references auth.users(id) on delete set null,
  author_name     text not null,
  author_position text,
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now(),
  foreign key (org_id, file_id) references desk.eo_file (org_id, id) on delete cascade
);
create index if not exists eo_note_file on desk.eo_note (file_id, id);

create table if not exists desk.eo_link (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  file_id       bigint not null,
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  url           text not null check (char_length(url) <= 1000 and url ~* '^https?://[^\s]+$'),
  added_by      uuid references auth.users(id) on delete set null,
  added_by_name text not null,
  created_at    timestamptz not null default now(),
  foreign key (org_id, file_id) references desk.eo_file (org_id, id) on delete cascade
);
create index if not exists eo_link_file on desk.eo_link (file_id, id);

create table if not exists desk.eo_move (
  id               bigint generated always as identity primary key,
  org_id           uuid not null,
  file_id          bigint not null,
  seq              integer not null,
  from_user        uuid references auth.users(id) on delete set null,
  from_name        text,
  from_position    text,
  to_user          uuid references auth.users(id) on delete set null,
  to_name          text not null,
  to_position      text,
  action           text not null check (action in ('originate', 'approval', 'comments', 'information', 'signature', 'return')),
  instruction      text check (instruction is null or char_length(instruction) <= 1000),
  sent_at          timestamptz not null default now(),
  done_at          timestamptz,                 -- when it left this person (forwarded, returned or closed)
  decision         text check (decision is null or decision in ('approved', 'rejected', 'returned')),
  decision_at      timestamptz,
  decision_remarks text check (decision_remarks is null or char_length(decision_remarks) <= 2000),
  unique (file_id, seq),
  foreign key (org_id, file_id) references desk.eo_file (org_id, id) on delete cascade
);
create index if not exists eo_move_to on desk.eo_move (to_user, sent_at desc);
create index if not exists eo_move_from on desk.eo_move (from_user, sent_at desc) where from_user is not null;

-- notifications can now point at a file or a task (0849) as well as a request
alter table desk.notification add column if not exists file_id bigint;
alter table desk.notification add column if not exists task_id bigint;

-- ============================================================ 2. guards (append-only)
create or replace function desk._eo_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Notings and correspondence links cannot be changed or removed';
end $$;
drop trigger if exists eo_note_no_change on desk.eo_note;
create trigger eo_note_no_change before update or delete on desk.eo_note for each row execute function desk._eo_append_only();
drop trigger if exists eo_link_no_change on desk.eo_link;
create trigger eo_link_no_change before update or delete on desk.eo_link for each row execute function desk._eo_append_only();

-- A stay can only be completed (time, decision); who, when and what was asked never change, and no stay is removed.
create or replace function desk._eo_move_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'The movement trail cannot be edited';
  end if;
  if new.org_id is distinct from old.org_id or new.file_id is distinct from old.file_id or new.seq is distinct from old.seq
     or new.from_user is distinct from old.from_user or new.from_name is distinct from old.from_name or new.from_position is distinct from old.from_position
     or new.to_user is distinct from old.to_user or new.to_name is distinct from old.to_name or new.to_position is distinct from old.to_position
     or new.action is distinct from old.action or new.instruction is distinct from old.instruction or new.sent_at is distinct from old.sent_at
     or (old.done_at is not null and new.done_at is distinct from old.done_at)
     or (old.decision is not null and (new.decision is distinct from old.decision or new.decision_remarks is distinct from old.decision_remarks)) then
    raise exception 'The movement trail cannot be edited';
  end if;
  return new;
end $$;
drop trigger if exists eo_move_guard on desk.eo_move;
create trigger eo_move_guard before update or delete on desk.eo_move for each row execute function desk._eo_move_guard();

create or replace function desk._eo_file_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return old; end if;
  raise exception 'A file cannot be deleted';
end $$;
drop trigger if exists eo_file_no_delete on desk.eo_file;
create trigger eo_file_no_delete before delete on desk.eo_file for each row execute function desk._eo_file_guard();

-- ============================================================ 3. who may see and do what
create or replace function desk._person_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), initcap(replace(replace(split_part(u.email, '@', 1), '.', ' '), '_', ' ')), 'Someone')
  from auth.users u where u.id = p_user
$$;

-- staff who can work: owner/admin members, desk admins, team leads, agents (the same people desk.agents lists)
create or replace function desk._eo_staff(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = p_user and g.role in ('desk_admin', 'team_lead', 'agent'))
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_user)
$$;

-- the people who may read files at all: staff who can work, and viewers (not committee members or ombudspersons)
create or replace function desk._eo_reader(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.has_role(p_org, 'viewer') and (desk.has_role(p_org, 'agent')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer'))
$$;

create or replace function desk._eo_position_of(p_org uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(p.name, ', ' order by p.name) from desk.eo_position p where p.org_id = p_org and p.holder = p_user and p.active
$$;

create or replace function desk._eo_in_trail(p_file bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.eo_file f where f.id = p_file and (f.created_by = auth.uid() or f.with_user = auth.uid()))
      or exists (select 1 from desk.eo_move m where m.file_id = p_file and (m.to_user = auth.uid() or m.from_user = auth.uid()))
$$;

create or replace function desk._eo_visible(p_file bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.eo_file f where f.id = p_file and desk._eo_reader(f.org_id)
                   and (not f.confidential or desk.has_role(f.org_id, 'desk_admin') or desk._eo_in_trail(f.id)))
$$;

-- the file, locked, if the caller holds it and may act (the same error for a file they cannot see)
create or replace function desk._eo_hold(p_file bigint) returns desk.eo_file
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file;
begin
  select * into f from desk.eo_file where id = p_file for update;
  if f.id is null or not desk._eo_visible(p_file) then raise exception 'File not found'; end if;
  if not desk.has_role(f.org_id, 'agent') then raise exception 'Your role cannot change files'; end if;
  if f.status <> 'open' then raise exception 'This file is closed'; end if;
  if f.with_user is distinct from auth.uid() then raise exception 'You do not hold this file'; end if;
  return f;
end $$;

-- in-app notice for a file or task (see desk.notify for tickets). Never breaks the action that called it.
create or replace function desk._notify_ref(p_org uuid, p_user uuid, p_kind text, p_file bigint, p_task bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_org is null or not desk._eo_staff(p_org, p_user) then return; end if;
  if exists (select 1 from desk.notification n where n.user_id = p_user and n.kind = p_kind and n.read_at is null
             and n.file_id is not distinct from p_file and n.task_id is not distinct from p_task) then return; end if;
  insert into desk.notification (org_id, user_id, kind, file_id, task_id) values (p_org, p_user, left(p_kind, 60), p_file, p_task);
end $$;

create or replace function desk._eo_sla_days(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.sla_days from desk.eo_setting s where s.org_id = p_org), 7)
$$;

create or replace function desk._eo_next_no(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_year integer := extract(year from (now() at time zone 'Asia/Kolkata'))::integer; n integer; v_prefix text;
begin
  insert into desk.eo_counter (org_id, year, last) values (p_org, v_year, 1)
  on conflict (org_id, year) do update set last = desk.eo_counter.last + 1 returning last into n;
  select s.file_prefix into v_prefix from desk.eo_setting s where s.org_id = p_org;
  return coalesce(v_prefix, 'FILE') || '/' || v_year || '/' || lpad(n::text, 4, '0');
end $$;

-- ============================================================ 4. row security (read only; writes use the functions)
alter table desk.eo_setting  enable row level security;
alter table desk.eo_counter  enable row level security;
alter table desk.eo_position enable row level security;
alter table desk.eo_file     enable row level security;
alter table desk.eo_note     enable row level security;
alter table desk.eo_link     enable row level security;
alter table desk.eo_move     enable row level security;

drop policy if exists eo_setting_read on desk.eo_setting;
create policy eo_setting_read on desk.eo_setting for select to authenticated using (desk._eo_reader(org_id));
drop policy if exists eo_position_read on desk.eo_position;
create policy eo_position_read on desk.eo_position for select to authenticated using (desk._eo_reader(org_id));
drop policy if exists eo_file_read on desk.eo_file;
create policy eo_file_read on desk.eo_file for select to authenticated
  using (desk._eo_reader(org_id) and (not confidential or desk.has_role(org_id, 'desk_admin') or desk._eo_in_trail(id)));
drop policy if exists eo_note_read on desk.eo_note;
create policy eo_note_read on desk.eo_note for select to authenticated using (desk._eo_visible(file_id));
drop policy if exists eo_link_read on desk.eo_link;
create policy eo_link_read on desk.eo_link for select to authenticated using (desk._eo_visible(file_id));
drop policy if exists eo_move_read on desk.eo_move;
create policy eo_move_read on desk.eo_move for select to authenticated using (desk._eo_visible(file_id));

revoke all on desk.eo_setting, desk.eo_counter, desk.eo_position, desk.eo_file, desk.eo_note, desk.eo_link, desk.eo_move from public, anon, authenticated;
grant select on desk.eo_setting, desk.eo_position, desk.eo_file, desk.eo_note, desk.eo_link, desk.eo_move to authenticated;
grant select, insert, update, delete on desk.eo_setting, desk.eo_counter, desk.eo_position, desk.eo_file, desk.eo_note, desk.eo_link, desk.eo_move to service_role;

-- ============================================================ 5. settings and positions (desk admin)
create or replace function desk.eo_setting_set(p_org uuid, p_prefix text, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can do this'; end if;
  if p_prefix is null or p_prefix !~ '^[A-Za-z0-9/-]{1,12}$' then raise exception 'The file number prefix is 1 to 12 letters, digits, / or -'; end if;
  if p_days is null or p_days not between 1 and 365 then raise exception 'Days must be between 1 and 365'; end if;
  insert into desk.eo_setting (org_id, file_prefix, sla_days) values (p_org, upper(p_prefix), p_days)
  on conflict (org_id) do update set file_prefix = excluded.file_prefix, sla_days = excluded.sla_days, updated_at = now();
end $$;

create or replace function desk.eo_position_set(p_org uuid, p_id bigint, p_name text, p_holder uuid, p_active boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_old desk.eo_position; f desk.eo_file; cur desk.eo_move;
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can do this'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then raise exception 'Give the post a name'; end if;
  if p_holder is not null and not desk._eo_staff(p_org, p_holder) then raise exception 'The person must be on the help desk team'; end if;
  if p_id is null then
    insert into desk.eo_position (org_id, name, holder, holder_name, active) values (p_org, btrim(p_name), p_holder, case when p_holder is not null then desk._person_name(p_holder) end, coalesce(p_active, true))
    returning id into v_id;
  else
    select * into v_old from desk.eo_position where id = p_id and org_id = p_org for update;
    if v_old.id is null then raise exception 'Post not found'; end if;
    update desk.eo_position set name = btrim(p_name), holder = p_holder, holder_name = case when p_holder is not null then desk._person_name(p_holder) end, active = coalesce(p_active, true)
     where id = p_id and org_id = p_org returning id into v_id;
    -- owner, 7 Dec: when a post changes hands, the open files the old holder has in that post go to the new holder
    if v_old.holder is not null and p_holder is not null and v_old.holder <> p_holder then
      for f in select * from desk.eo_file where org_id = p_org and status = 'open' and with_user = v_old.holder and with_position = v_old.name for update loop
        cur := desk._eo_open_move(f.id);
        update desk.eo_move set done_at = now() where id = cur.id;
        insert into desk.eo_move (org_id, file_id, seq, from_user, from_name, from_position, to_user, to_name, to_position, action, instruction)
        values (p_org, f.id, cur.seq + 1, v_old.holder, v_old.holder_name, v_old.name, p_holder, desk._person_name(p_holder), btrim(p_name),
                case when cur.action in ('originate', 'return') then 'comments' else cur.action end,
                'Handed over: the post ' || v_old.name || ' changed hands' || coalesce(' (' || cur.instruction || ')', ''));
        insert into desk.eo_note (org_id, file_id, kind, author, author_name, author_position, body)
        values (p_org, f.id, 'system', auth.uid(), desk._person_name(auth.uid()), null,
                'Post ' || v_old.name || ' handed over from ' || coalesce(v_old.holder_name, 'the previous holder') || ' to ' || desk._person_name(p_holder) || '; the file moved with it.');
        update desk.eo_file set with_user = p_holder, with_name = desk._person_name(p_holder), with_position = btrim(p_name), since = now(), overdue_notified_at = null where id = f.id;
        perform desk._notify_ref(p_org, p_holder, 'file_received', f.id, null);
      end loop;
    end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A post with this name already exists';
end $$;

-- ============================================================ 6. the file
-- p_in: subject, category, priority, confidential, ticket_id, note (first noting), link_title + link_url (first correspondence)
create or replace function desk.eo_file_create(p_org uuid, p_in jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_name text; v_pos text; v_id bigint; v_subject text := btrim(coalesce(p_in ->> 'subject', ''));
  v_pri text := coalesce(nullif(p_in ->> 'priority', ''), 'normal'); v_conf boolean := coalesce((p_in ->> 'confidential')::boolean, false);
  v_ticket bigint := nullif(p_in ->> 'ticket_id', '')::bigint; v_note text := btrim(coalesce(p_in ->> 'note', '')); t desk.ticket;
begin
  if v_me is null or not desk.has_role(p_org, 'agent') then raise exception 'Your role cannot create files'; end if;
  if char_length(v_subject) not between 3 and 250 then raise exception 'The subject is 3 to 250 characters'; end if;
  if v_pri not in ('low', 'normal', 'high', 'urgent') then raise exception 'Unknown priority'; end if;
  if v_ticket is not null then
    t := desk._agent_ticket(v_ticket);
    if t.org_id <> p_org then raise exception 'Request not found'; end if;
  end if;
  v_name := desk._person_name(v_me); v_pos := desk._eo_position_of(p_org, v_me);
  insert into desk.eo_file (org_id, file_no, subject, category, priority, confidential, ticket_id, with_user, with_name, with_position, created_by, created_by_name)
  values (p_org, desk._eo_next_no(p_org), v_subject, nullif(left(btrim(coalesce(p_in ->> 'category', '')), 80), ''), v_pri, v_conf, v_ticket, v_me, v_name, v_pos, v_me, v_name)
  returning id into v_id;
  insert into desk.eo_move (org_id, file_id, seq, to_user, to_name, to_position, action) values (p_org, v_id, 1, v_me, v_name, v_pos, 'originate');
  if v_note <> '' then
    insert into desk.eo_note (org_id, file_id, author, author_name, author_position, body) values (p_org, v_id, v_me, v_name, v_pos, v_note);
  end if;
  if nullif(btrim(coalesce(p_in ->> 'link_url', '')), '') is not null then
    insert into desk.eo_link (org_id, file_id, title, url, added_by, added_by_name)
    values (p_org, v_id, coalesce(nullif(btrim(p_in ->> 'link_title'), ''), 'Correspondence'), btrim(p_in ->> 'link_url'), v_me, v_name);
  end if;
  return v_id;
end $$;

create or replace function desk.eo_note_add(p_file bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); v_id bigint;
begin
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then raise exception 'Write the noting (up to 4000 characters)'; end if;
  insert into desk.eo_note (org_id, file_id, author, author_name, author_position, body)
  values (f.org_id, f.id, auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()), btrim(p_body)) returning id into v_id;
  return v_id;
end $$;

create or replace function desk.eo_link_add(p_file bigint, p_title text, p_url text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); v_id bigint;
begin
  if p_url is null or btrim(p_url) !~* '^https?://[^\s]+$' or char_length(btrim(p_url)) > 1000 then raise exception 'The link must start with http:// or https://'; end if;
  insert into desk.eo_link (org_id, file_id, title, url, added_by, added_by_name)
  values (f.org_id, f.id, coalesce(nullif(left(btrim(coalesce(p_title, '')), 200), ''), 'Correspondence'), btrim(p_url), auth.uid(), desk._person_name(auth.uid())) returning id into v_id;
  return v_id;
end $$;

-- the stay the file is in now (the person holding it)
create or replace function desk._eo_open_move(p_file bigint) returns desk.eo_move
language sql stable security definer set search_path = '' as $$
  select m from desk.eo_move m where m.file_id = p_file and m.done_at is null order by m.seq desc limit 1
$$;

-- hand the file to the next stay: closes the current one, opens the next, updates the holder
create or replace function desk._eo_pass(f desk.eo_file, p_to uuid, p_to_pos text, p_action text, p_instruction text, p_decision text, p_remarks text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare cur desk.eo_move := desk._eo_open_move(f.id); v_me uuid := auth.uid(); v_to_name text := desk._person_name(p_to); v_pos text := coalesce(p_to_pos, desk._eo_position_of(f.org_id, p_to)); v_id bigint;
begin
  update desk.eo_move set done_at = now(),
         decision = case when cur.decision is null then p_decision else decision end,
         decision_at = case when cur.decision is null and p_decision is not null then now() else decision_at end,
         decision_remarks = case when cur.decision is null and p_decision is not null then p_remarks else decision_remarks end
   where id = cur.id;
  insert into desk.eo_move (org_id, file_id, seq, from_user, from_name, from_position, to_user, to_name, to_position, action, instruction)
  values (f.org_id, f.id, cur.seq + 1, v_me, desk._person_name(v_me), desk._eo_position_of(f.org_id, v_me), p_to, v_to_name, v_pos, p_action, nullif(btrim(coalesce(p_instruction, '')), ''))
  returning id into v_id;
  update desk.eo_file set with_user = p_to, with_name = v_to_name, with_position = v_pos, since = now(), overdue_notified_at = null where id = f.id;
  perform desk._notify_ref(f.org_id, p_to, case when p_action = 'return' then 'file_returned' else 'file_received' end, f.id, null);
  return v_id;
end $$;

-- send or forward to a person OR a post, with the action asked of them; an optional noting goes in first
create or replace function desk.eo_forward(p_file bigint, p_to_user uuid, p_to_position bigint, p_action text, p_instruction text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); v_to uuid := p_to_user; v_pname text; p desk.eo_position;
begin
  if p_action not in ('approval', 'comments', 'information', 'signature') then raise exception 'Choose what is needed: approval, comments, information or signature'; end if;
  if (p_to_user is null) = (p_to_position is null) then raise exception 'Choose a person or a post'; end if;
  if p_to_position is not null then
    select * into p from desk.eo_position where id = p_to_position and org_id = f.org_id and active;
    if p.id is null then raise exception 'Post not found'; end if;
    if p.holder is null then raise exception 'This post has no one in it at the moment'; end if;
    v_to := p.holder; v_pname := p.name;
  end if;
  if v_to = auth.uid() then raise exception 'You already hold this file'; end if;
  if not desk._eo_staff(f.org_id, v_to) then raise exception 'A file can only be sent to someone on the help desk team'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 0 then perform desk.eo_note_add(p_file, p_note); end if;
  return desk._eo_pass(f, v_to, v_pname, p_action, p_instruction, null, null);
end $$;

-- send back to the person it came from; the reason is required and stays on the trail
create or replace function desk.eo_return(p_file bigint, p_remarks text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); cur desk.eo_move := desk._eo_open_move(p_file);
begin
  if char_length(btrim(coalesce(p_remarks, ''))) not between 3 and 2000 then raise exception 'Say why the file is returned'; end if;
  if cur.from_user is null then raise exception 'This file started with you, there is no one to return it to'; end if;
  if not desk._eo_staff(f.org_id, cur.from_user) then raise exception 'The person it came from is no longer on the help desk team'; end if;
  insert into desk.eo_note (org_id, file_id, kind, author, author_name, author_position, body)
  values (f.org_id, f.id, 'decision', auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()), 'Returned to ' || cur.from_name || ': ' || btrim(p_remarks));
  return desk._eo_pass(f, cur.from_user, cur.from_position, 'return', btrim(p_remarks), 'returned', btrim(p_remarks));
end $$;

-- approve or reject at this stage (once); the file stays with the holder, who then sends it on or closes it
create or replace function desk.eo_decide(p_file bigint, p_decision text, p_remarks text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); cur desk.eo_move := desk._eo_open_move(p_file); v_r text := btrim(coalesce(p_remarks, ''));
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'Decide approved or rejected'; end if;
  if cur.decision is not null then raise exception 'A decision is already recorded at this stage'; end if;
  if p_decision = 'rejected' and char_length(v_r) < 3 then raise exception 'Say why it is rejected'; end if;
  if char_length(v_r) > 2000 then raise exception 'The remarks are too long'; end if;
  update desk.eo_move set decision = p_decision, decision_at = now(), decision_remarks = nullif(v_r, '') where id = cur.id;
  insert into desk.eo_note (org_id, file_id, kind, author, author_name, author_position, body)
  values (f.org_id, f.id, 'decision', auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()),
          case p_decision when 'approved' then 'Approved' else 'Rejected' end || case when v_r <> '' then ': ' || v_r else '' end);
end $$;

create or replace function desk.eo_close(p_file bigint, p_decision text, p_remarks text) returns void
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file := desk._eo_hold(p_file); cur desk.eo_move := desk._eo_open_move(p_file); v_r text := btrim(coalesce(p_remarks, ''));
begin
  if p_decision not in ('approved', 'rejected', 'disposed') then raise exception 'Close with approved, rejected or disposed'; end if;
  if char_length(v_r) not between 3 and 2000 then raise exception 'Give the closing remarks'; end if;
  update desk.eo_move set done_at = now() where id = cur.id;
  update desk.eo_file set status = 'closed', closed_at = now(), closed_by = auth.uid(), closed_by_name = desk._person_name(auth.uid()), decision = p_decision, closing_remarks = v_r where id = f.id;
  insert into desk.eo_note (org_id, file_id, kind, author, author_name, author_position, body)
  values (f.org_id, f.id, 'decision', auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()),
          'File closed (' || p_decision || '): ' || v_r);
end $$;

-- desk admin: a closed file was closed by mistake; it goes back to the person who closed it
create or replace function desk.eo_reopen(p_file bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file; v_to uuid; v_last desk.eo_move; v_r text := btrim(coalesce(p_reason, ''));
begin
  select * into f from desk.eo_file where id = p_file for update;
  if f.id is null or not desk._eo_visible(p_file) then raise exception 'File not found'; end if;
  if not desk.has_role(f.org_id, 'desk_admin') then raise exception 'Only a desk admin can reopen a file'; end if;
  if f.status <> 'closed' then raise exception 'This file is not closed'; end if;
  if char_length(v_r) not between 3 and 1000 then raise exception 'Say why the file is reopened'; end if;
  v_to := f.closed_by;
  if v_to is null or not desk._eo_staff(f.org_id, v_to) then v_to := auth.uid(); end if;
  select * into v_last from desk.eo_move where file_id = f.id order by seq desc limit 1;
  update desk.eo_file set status = 'open', closed_at = null, closed_by = null, closed_by_name = null, decision = null, closing_remarks = null, archived_at = null,
         with_user = v_to, with_name = desk._person_name(v_to), with_position = desk._eo_position_of(f.org_id, v_to), since = now(), overdue_notified_at = null
   where id = f.id;
  insert into desk.eo_move (org_id, file_id, seq, from_user, from_name, from_position, to_user, to_name, to_position, action, instruction)
  values (f.org_id, f.id, v_last.seq + 1, auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()), v_to, desk._person_name(v_to),
          desk._eo_position_of(f.org_id, v_to), 'information', 'Reopened: ' || v_r);
  insert into desk.eo_note (org_id, file_id, kind, author, author_name, author_position, body)
  values (f.org_id, f.id, 'system', auth.uid(), desk._person_name(auth.uid()), desk._eo_position_of(f.org_id, auth.uid()), 'File reopened: ' || v_r);
  perform desk._notify_ref(f.org_id, v_to, 'file_received', f.id, null);
end $$;

create or replace function desk.eo_archive(p_file bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file;
begin
  select * into f from desk.eo_file where id = p_file for update;
  if f.id is null or not desk._eo_visible(p_file) then raise exception 'File not found'; end if;
  if f.status <> 'closed' then raise exception 'Close the file before archiving it'; end if;
  if not (desk.has_role(f.org_id, 'desk_admin') or (desk.has_role(f.org_id, 'agent') and auth.uid() in (f.closed_by, f.created_by))) then raise exception 'Only a desk admin, or the person who closed or made the file, can archive it'; end if;
  update desk.eo_file set archived_at = coalesce(archived_at, now()) where id = f.id;
end $$;

-- ============================================================ 7. reading
-- Lists for the screens. Runs as the caller, so row security decides what is in them.
-- p_box: inbox (with me), pending (with me for p_days or more), sent (I forwarded it, still open), overdue (open, past the limit),
--        open (all open files I may see), closed, archived
create or replace function desk.eo_list(p_org uuid, p_box text, p_days integer default null, p_q text default null)
returns table (id bigint, file_no text, subject text, category text, priority text, confidential boolean, status text, ticket_id bigint,
               with_user uuid, with_name text, with_position text, since timestamptz, days_held numeric, overdue boolean,
               from_name text, action text, created_by_name text, created_at timestamptz, closed_at timestamptz, decision text, archived_at timestamptz)
language sql stable set search_path = '' as $$
  with s as (select desk._eo_sla_days(p_org) as d)
  select f.id, f.file_no, f.subject, f.category, f.priority, f.confidential, f.status, f.ticket_id, f.with_user, f.with_name, f.with_position, f.since,
         round((extract(epoch from (now() - f.since)) / 86400)::numeric, 1),
         f.status = 'open' and now() - f.since > make_interval(days => s.d),
         m.from_name, m.action, f.created_by_name, f.created_at, f.closed_at, f.decision, f.archived_at
    from desk.eo_file f cross join s
    left join lateral (select x.from_name, x.action from desk.eo_move x where x.file_id = f.id order by x.seq desc limit 1) m on true
   where f.org_id = p_org
     and case p_box
           when 'inbox'    then f.status = 'open' and f.with_user = auth.uid()
           when 'pending'  then f.status = 'open' and f.with_user = auth.uid() and now() - f.since >= make_interval(days => greatest(coalesce(p_days, 1), 0))
           when 'sent'     then f.status = 'open' and f.with_user is distinct from auth.uid() and exists (select 1 from desk.eo_move x where x.file_id = f.id and x.from_user = auth.uid())
           when 'overdue'  then f.status = 'open' and now() - f.since > make_interval(days => s.d)
           when 'open'     then f.status = 'open'
           when 'closed'   then f.status = 'closed' and f.archived_at is null
           when 'archived' then f.archived_at is not null
           else false end
     and (nullif(btrim(coalesce(p_q, '')), '') is null or f.file_no ilike '%' || btrim(p_q) || '%' or f.subject ilike '%' || btrim(p_q) || '%')
   order by case when p_box in ('inbox', 'pending', 'overdue', 'open') then extract(epoch from f.since) else -extract(epoch from f.created_at) end
   limit 500
$$;

-- One file with its notings, links and trail. A desk admin opening a confidential file they are not part of is logged.
create or replace function desk.eo_file_view(p_file bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f desk.eo_file;
begin
  select * into f from desk.eo_file where id = p_file;
  if f.id is null or not desk._eo_visible(p_file) then raise exception 'File not found'; end if;
  if f.confidential and not desk._eo_in_trail(f.id) then
    perform desk.access_event(f.org_id, 'view', 'eo_file', f.id::text, f.file_no, null, jsonb_build_object('confidential', true));
  end if;
  return jsonb_build_object(
    'file', to_jsonb(f) - 'overdue_notified_at',
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.id) from desk.eo_note n where n.file_id = f.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from desk.eo_link l where l.file_id = f.id), '[]'::jsonb),
    'moves', coalesce((select jsonb_agg(to_jsonb(m) order by m.seq) from desk.eo_move m where m.file_id = f.id), '[]'::jsonb),
    'ticket', (select jsonb_build_object('id', t.id, 'ref', t.ref, 'subject', t.subject) from desk.ticket t
                where t.id = f.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)),
    'can_act', f.status = 'open' and f.with_user = auth.uid() and desk.has_role(f.org_id, 'agent'),
    'is_admin', desk.has_role(f.org_id, 'desk_admin'),
    'sla_days', desk._eo_sla_days(f.org_id));
end $$;

-- Dashboard: counts, pending by person, average time held per desk (post, else person). Counts only; no subjects.
create or replace function desk.eo_report(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sla integer := desk._eo_sla_days(p_org);
begin
  if not (desk.has_role(p_org, 'team_lead') or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer')) or not desk.has_role(p_org, 'viewer') then
    raise exception 'Only team leads, desk admins and viewers can read the file dashboard';
  end if;
  return jsonb_build_object(
    'sla_days', v_sla,
    'open', (select count(*) from desk.eo_file f where f.org_id = p_org and f.status = 'open'),
    'overdue', (select count(*) from desk.eo_file f where f.org_id = p_org and f.status = 'open' and now() - f.since > make_interval(days => v_sla)),
    'closed_30d', (select count(*) from desk.eo_file f where f.org_id = p_org and f.status = 'closed' and f.closed_at > now() - interval '30 days'),
    'avg_close_days', (select round(avg(extract(epoch from (f.closed_at - f.created_at)) / 86400)::numeric, 1) from desk.eo_file f
                        where f.org_id = p_org and f.status = 'closed' and f.closed_at > now() - interval '90 days'),
    'by_person', coalesce((select jsonb_agg(x order by (x ->> 'pending')::int desc, x ->> 'name') from (
        select jsonb_build_object('user_id', f.with_user, 'name', coalesce(max(f.with_name), 'Unknown'), 'position', max(f.with_position), 'pending', count(*),
                 'overdue', count(*) filter (where now() - f.since > make_interval(days => v_sla)),
                 'oldest_days', round(max(extract(epoch from (now() - f.since)) / 86400)::numeric, 1)) as x
          from desk.eo_file f where f.org_id = p_org and f.status = 'open' group by f.with_user) q), '[]'::jsonb),
    'by_desk', coalesce((select jsonb_agg(x order by (x ->> 'stays')::int desc, x ->> 'desk') from (
        select jsonb_build_object('desk', coalesce(m.to_position, m.to_name), 'stays', count(*),
                 'avg_hours', round(avg(extract(epoch from (m.done_at - m.sent_at)) / 3600)::numeric, 1)) as x
          from desk.eo_move m where m.org_id = p_org and m.done_at is not null and m.sent_at > now() - interval '180 days'
         group by coalesce(m.to_position, m.to_name)) q), '[]'::jsonb));
end $$;

-- ============================================================ 8. overdue alerts (hourly, by cron)
-- A file held longer than the limit tells its holder and the team leads (else desk admins) once; a new move starts the count again.
create or replace function desk.eo_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; u uuid; n integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('desk.eo_sweep')) then return 0; end if;
  for r in
    with b as (
      update desk.eo_file set overdue_notified_at = now()
       where id in (select f.id from desk.eo_file f where f.status = 'open' and f.overdue_notified_at is null
                       and f.since < now() - make_interval(days => desk._eo_sla_days(f.org_id)) and desk.writable(f.org_id) limit 1000)
      returning id, org_id, with_user)
    select * from b loop
    n := n + 1;
    perform desk._notify_ref(r.org_id, r.with_user, 'file_overdue', r.id, null);
    for u in select l.user_id from desk._lead_users(r.org_id, null) l loop perform desk._notify_ref(r.org_id, u, 'file_overdue', r.id, null); end loop;
  end loop;
  return n;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'desk-eoffice-sweep';
    perform cron.schedule('desk-eoffice-sweep', '17 * * * *', 'select desk.eo_sweep();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $c$;

-- ============================================================ 9. grants
revoke all on function desk._person_name(uuid), desk._eo_staff(uuid, uuid), desk._eo_position_of(uuid, uuid), desk._eo_hold(bigint), desk._notify_ref(uuid, uuid, text, bigint, bigint),
  desk._eo_sla_days(uuid), desk._eo_next_no(uuid), desk._eo_open_move(bigint), desk._eo_pass(desk.eo_file, uuid, text, text, text, text, text), desk.eo_sweep()
  from public, anon, authenticated;
-- row policies and the list function call these as the signed-in user
revoke all on function desk._eo_reader(uuid), desk._eo_in_trail(bigint), desk._eo_visible(bigint) from public, anon;
grant execute on function desk._eo_reader(uuid), desk._eo_in_trail(bigint), desk._eo_visible(bigint), desk._eo_sla_days(uuid) to authenticated;
revoke all on function desk.eo_setting_set(uuid, text, integer), desk.eo_position_set(uuid, bigint, text, uuid, boolean), desk.eo_file_create(uuid, jsonb), desk.eo_note_add(bigint, text),
  desk.eo_link_add(bigint, text, text), desk.eo_forward(bigint, uuid, bigint, text, text, text), desk.eo_return(bigint, text), desk.eo_decide(bigint, text, text),
  desk.eo_close(bigint, text, text), desk.eo_reopen(bigint, text), desk.eo_archive(bigint), desk.eo_list(uuid, text, integer, text), desk.eo_file_view(bigint), desk.eo_report(uuid)
  from public, anon;
grant execute on function desk.eo_setting_set(uuid, text, integer), desk.eo_position_set(uuid, bigint, text, uuid, boolean), desk.eo_file_create(uuid, jsonb), desk.eo_note_add(bigint, text),
  desk.eo_link_add(bigint, text, text), desk.eo_forward(bigint, uuid, bigint, text, text, text), desk.eo_return(bigint, text), desk.eo_decide(bigint, text, text),
  desk.eo_close(bigint, text, text), desk.eo_reopen(bigint, text), desk.eo_archive(bigint), desk.eo_list(uuid, text, integer, text), desk.eo_file_view(bigint), desk.eo_report(uuid) to authenticated;
grant execute on function desk.eo_sweep(), desk._notify_ref(uuid, uuid, text, bigint, bigint) to service_role;

notify pgrst, 'reload schema';
commit;
