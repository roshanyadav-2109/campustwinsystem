-- 0313: Eternity HR's own chat (no Slack or Teams).
--   1. tables: settings, conversations, members, messages, blocks, reports
--   2. who may see what (helpers and row security): members only; HR roles see the "Ask HR" desk, never private chats
--   3. starting chats: one-to-one, Ask HR desk, HR announcements, groups, team groups from the people tree
--   4. messages: send, edit and delete (15 minutes), mentions, replies, files, read markers, polling by cursor
--   5. cards for approvals and notices from "Eternity HR" in each person's own channel
--   6. block, report, export, retention purge
--   7. the bell counts unread chat; the demo gets a few sample conversations
-- Messages are never written to the audit log (it would copy private text into HR's reach).
begin;

-- the patch helper (session-only)
create or replace function pg_temp.patch_fn(p_sig text, p_old text, p_new text, p_marker text) returns void language plpgsql as $$
declare d text; n integer; v_crlf text := chr(13) || chr(10);
        v_old text := replace(p_old, chr(13) || chr(10), chr(10)); v_new text := replace(p_new, chr(13) || chr(10), chr(10));
begin
  d := pg_get_functiondef(p_sig::regprocedure);
  if position(p_marker in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, v_old, ''))) / greatest(length(v_old), 1);
  if n = 0 and position(v_crlf in d) > 0 then
    v_old := replace(v_old, chr(10), v_crlf); v_new := replace(v_new, chr(10), v_crlf);
    n := (length(d) - length(replace(d, v_old, ''))) / greatest(length(v_old), 1);
  end if;
  if n <> 1 then raise exception 'patch %: expected the text once, found % times: %', p_sig, n, left(p_old, 90); end if;
  execute replace(d, v_old, v_new);
end $$;

-- ============================================================ 1. tables
create sequence if not exists hr.chat_rev_seq;

create table if not exists hr.chat_setting (
  org_id           uuid primary key references core.organisation(id) on delete cascade,
  dm_scope         text not null default 'anyone' check (dm_scope in ('anyone', 'limited')),
  team_groups      boolean not null default false,
  allow_files      boolean not null default true,
  retention_months integer check (retention_months is null or retention_months between 1 and 120),
  updated_by       uuid,
  updated_at       timestamptz not null default now()
);

create table if not exists hr.chat_conv (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('direct', 'group', 'team', 'announce', 'desk', 'system')),
  key          text not null check (char_length(key) <= 120),
  title        text check (title is null or char_length(title) <= 120),
  subject_user uuid,                      -- desk: the person asking; system: the person it belongs to
  created_by   uuid,
  status       text not null default 'open' check (status in ('open', 'closed')),
  assigned_to  uuid,
  last_msg_id  bigint not null default 0,
  last_msg_at  timestamptz,
  last_sender  uuid,
  closed_at    timestamptz,
  created_at   timestamptz not null default now(),
  unique (org_id, key)
);
create index if not exists chat_conv_desk on hr.chat_conv (org_id, status, last_msg_at desc) where kind = 'desk';

create table if not exists hr.chat_member (
  conv_id      bigint not null references hr.chat_conv(id) on delete cascade,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         text not null default 'member' check (role in ('member', 'admin')),
  last_read_id bigint not null default 0,
  joined_at    timestamptz not null default now(),
  primary key (conv_id, user_id)
);
create index if not exists chat_member_user on hr.chat_member (user_id, org_id);

create table if not exists hr.chat_message (
  id         bigint generated always as identity primary key,
  rev        bigint not null default nextval('hr.chat_rev_seq'),
  org_id     uuid not null references core.organisation(id) on delete cascade,
  conv_id    bigint not null references hr.chat_conv(id) on delete cascade,
  sender_id  uuid,                         -- null = Eternity HR
  kind       text not null check (kind in ('text', 'file', 'card', 'notice')),
  body       text not null default '' check (char_length(body) <= 4000),
  reply_to   bigint,
  mentions   uuid[] not null default '{}',
  att_key    text check (att_key is null or char_length(att_key) <= 400),
  att_name   text check (att_name is null or char_length(att_name) <= 200),
  att_type   text,
  att_size   integer check (att_size is null or att_size between 1 and 10485760),
  card_kind  text check (card_kind is null or card_kind in ('leave', 'fix', 'comp_off', 'claim')),
  card_ref   bigint,
  link       text check (link is null or (link like '/%' and link not like '//%' and char_length(link) <= 200)),
  created_at timestamptz not null default now(),
  touched_at timestamptz not null default clock_timestamp(),
  edited_at  timestamptz,
  deleted_at timestamptz
);
create index if not exists chat_message_conv on hr.chat_message (conv_id, id desc);
create index if not exists chat_message_rev on hr.chat_message (conv_id, rev);
create index if not exists chat_message_age on hr.chat_message (org_id, created_at);
create unique index if not exists chat_message_card on hr.chat_message (conv_id, card_kind, card_ref) where kind = 'card';

create table if not exists hr.chat_block (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id, blocked_id)
);

create table if not exists hr.chat_report (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  conv_id     bigint,
  message_id  bigint,
  reporter_id uuid not null,
  reported_id uuid,
  reason      text not null check (char_length(reason) between 1 and 500),
  snapshot    text check (snapshot is null or char_length(snapshot) <= 1000),   -- only the reported message, shared by the reporter
  status      text not null default 'open' check (status in ('open', 'seen')),
  created_at  timestamptz not null default now()
);
create index if not exists chat_report_org on hr.chat_report (org_id, status, created_at desc);

alter table hr.chat_setting enable row level security;
alter table hr.chat_conv    enable row level security;
alter table hr.chat_member  enable row level security;
alter table hr.chat_message enable row level security;
alter table hr.chat_block   enable row level security;
alter table hr.chat_report  enable row level security;
revoke all on hr.chat_setting, hr.chat_conv, hr.chat_member, hr.chat_message, hr.chat_block, hr.chat_report from public, anon, authenticated;
grant select on hr.chat_conv, hr.chat_member, hr.chat_message, hr.chat_block to authenticated;
grant select, insert, update, delete on hr.chat_setting, hr.chat_conv, hr.chat_member, hr.chat_message, hr.chat_block, hr.chat_report to service_role;
grant usage on sequence hr.chat_rev_seq to service_role;

select hr.attach_write_guard('hr.chat_setting'), hr.attach_write_guard('hr.chat_conv'), hr.attach_write_guard('hr.chat_member'),
       hr.attach_write_guard('hr.chat_message'), hr.attach_write_guard('hr.chat_block'), hr.attach_write_guard('hr.chat_report');
select hr.attach_audit('hr.chat_setting');

-- ============================================================ 2. who may see what
create or replace function hr._chat_in(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and p_org is not null and hr.subscribed(p_org)
     and exists (select 1 from core.organisation o where o.id = p_org and o.status = 'active')
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'suspended')
     and (hr.my_employee(p_org) is not null
          or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
          or hr.is_admin(p_org))
$$;

-- HR Head or HR Executive (the desk, announcements, groups)
create or replace function hr._chat_hr(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'hr_exec'), false)
$$;

-- The one reading rule. Private chats, groups and teams: only members. The desk: the person who asked and HR.
-- Announcements: everyone in the organisation. Notices: only their owner. The owner and HR get nothing more.
create or replace function hr._chat_can_read(p_conv bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select hr._chat_in(c.org_id) and case c.kind
      when 'announce' then true
      when 'desk' then c.subject_user = auth.uid() or hr._chat_hr(c.org_id)
      when 'system' then c.subject_user = auth.uid()
      else exists (select 1 from hr.chat_member m where m.conv_id = c.id and m.user_id = auth.uid()) end
    from hr.chat_conv c where c.id = p_conv), false)
$$;

create or replace function hr._chat_name(p_org uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select e.full_name from hr.employee e where e.org_id = p_org and e.user_id = p_user order by (e.status = 'left'), e.id limit 1),
    (select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1)) from auth.users u where u.id = p_user),
    'Someone')
$$;

drop policy if exists chat_conv_read on hr.chat_conv;
create policy chat_conv_read on hr.chat_conv for select to authenticated using (hr._chat_can_read(id));
drop policy if exists chat_member_read on hr.chat_member;
create policy chat_member_read on hr.chat_member for select to authenticated using (hr._chat_can_read(conv_id));
drop policy if exists chat_message_read on hr.chat_message;
create policy chat_message_read on hr.chat_message for select to authenticated using (hr._chat_can_read(conv_id));
drop policy if exists chat_block_own on hr.chat_block;
create policy chat_block_own on hr.chat_block for select to authenticated using (user_id = auth.uid());

-- ============================================================ 3. making conversations
create or replace function hr._chat_conv_get(p_org uuid, p_kind text, p_key text, p_title text, p_subject uuid, p_by uuid, p_members uuid[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into hr.chat_conv (org_id, kind, key, title, subject_user, created_by) values (p_org, p_kind, p_key, p_title, p_subject, p_by)
  on conflict (org_id, key) do nothing returning id into v_id;
  if v_id is null then select id into v_id from hr.chat_conv where org_id = p_org and key = p_key; end if;
  if p_members is not null and array_length(p_members, 1) > 0 then
    insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) select v_id, p_org, u, 0 from unnest(p_members) u
    on conflict do nothing;
  end if;
  return v_id;
end $$;

create or replace function hr._chat_sys(p_org uuid, p_user uuid) returns bigint
language sql security definer set search_path = '' as $$
  select hr._chat_conv_get(p_org, 'system', 'sys:' || p_user::text, 'Eternity HR', p_user, null, array[p_user])
$$;

-- Writes one message and moves the conversation's markers. Returns null when a card for this request is already there.
create or replace function hr._chat_insert(p_conv bigint, p_sender uuid, p_kind text, p_body text, p_reply bigint default null, p_mentions uuid[] default '{}',
                                          p_att jsonb default null, p_card_kind text default null, p_card_ref bigint default null, p_link text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id bigint;
begin
  select org_id into v_org from hr.chat_conv where id = p_conv;
  if v_org is null then return null; end if;
  insert into hr.chat_message (org_id, conv_id, sender_id, kind, body, reply_to, mentions, att_key, att_name, att_type, att_size, card_kind, card_ref, link)
  values (v_org, p_conv, p_sender, p_kind, coalesce(p_body, ''), p_reply, coalesce(p_mentions, '{}'), p_att ->> 'key', p_att ->> 'name', p_att ->> 'type',
          nullif(p_att ->> 'size', '')::int, p_card_kind, p_card_ref, p_link)
  on conflict (conv_id, card_kind, card_ref) where kind = 'card' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  update hr.chat_conv set last_msg_id = v_id, last_msg_at = now(), last_sender = p_sender where id = p_conv;
  if p_sender is not null then
    update hr.chat_member set last_read_id = greatest(last_read_id, v_id) where conv_id = p_conv and user_id = p_sender;
  end if;
  return v_id;
end $$;

-- Setting rows are made on first use.
create or replace function hr._chat_cfg(p_org uuid) returns hr.chat_setting
language sql stable security definer set search_path = '' as $$
  select coalesce((select s from hr.chat_setting s where s.org_id = p_org), row(p_org, 'anyone', false, true, null, null, now())::hr.chat_setting)
$$;

-- Can this person start a one-to-one chat with that one (the organisation's setting)?
create or replace function hr._chat_may_dm(p_org uuid, p_me uuid, p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee e where e.org_id = p_org and e.user_id = p_other and e.status <> 'left')
         or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = p_other)
$$;

create or replace function hr._chat_dm_allowed(p_org uuid, p_me uuid, p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr._chat_may_dm(p_org, p_me, p_other)
     and ((hr._chat_cfg(p_org)).dm_scope = 'anyone'
          or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec') and g.user_id in (p_me, p_other))
          or exists (select 1 from hr.employee a, hr.employee b
                      where a.org_id = p_org and b.org_id = p_org and a.user_id = p_me and b.user_id = p_other
                        and (a.manager_id = b.id or b.manager_id = a.id)))
$$;

create or replace function hr._chat_blocked(p_org uuid, p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.chat_block b where b.org_id = p_org and ((b.user_id = p_a and b.blocked_id = p_b) or (b.user_id = p_b and b.blocked_id = p_a)))
$$;

create or replace function hr.chat_start_direct(p_org uuid, p_other uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id bigint;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if p_other is null or p_other = v_me then raise exception 'Choose someone else'; end if;
  if not hr._chat_dm_allowed(p_org, v_me, p_other) then raise exception 'You cannot start a chat with this person. Ask HR if this is a mistake.'; end if;
  if hr._chat_blocked(p_org, v_me, p_other) then raise exception 'You cannot message this person'; end if;
  v_id := hr._chat_conv_get(p_org, 'direct', 'dm:' || least(v_me::text, p_other::text) || ':' || greatest(v_me::text, p_other::text), null, null, v_me, array[v_me, p_other]);
  return v_id;
end $$;

-- People to start a chat with (employees with a login), by name or code.
create or replace function hr.chat_people(p_org uuid, p_q text default '', p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_q text := replace(replace(replace(coalesce(btrim(p_q), ''), '\', '\\'), '%', '\%'), '_', '\_'); v_lim boolean;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  v_lim := (hr._chat_cfg(p_org)).dm_scope = 'limited';
  return coalesce((select jsonb_agg(jsonb_build_object('user', x.user_id, 'name', x.full_name, 'code', x.code, 'department', x.dept) order by x.full_name)
    from (select e.user_id, e.full_name, e.code, d.name as dept
            from hr.employee e left join hr.department d on d.id = e.department_id
           where e.org_id = p_org and e.user_id is not null and e.user_id <> v_me and e.status <> 'left'
             and (v_q = '' or e.full_name ilike '%' || v_q || '%' or e.code ilike v_q || '%')
             and (not v_lim or hr._chat_dm_allowed(p_org, v_me, e.user_id))
           order by e.full_name limit least(greatest(coalesce(p_limit, 20), 1), 50)) x), '[]'::jsonb);
end $$;

-- Ask HR: the person's own thread with the HR desk.
create or replace function hr.chat_desk_open(p_org uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  return hr._chat_conv_get(p_org, 'desk', 'desk:' || v_me::text, 'Ask HR', v_me, v_me, array[v_me]);
end $$;

-- ============================================================ 4. settings
create or replace function hr.chat_setting_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s hr.chat_setting;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  s := hr._chat_cfg(p_org);
  return jsonb_build_object('dm_scope', s.dm_scope, 'team_groups', s.team_groups, 'allow_files', s.allow_files, 'retention_months', s.retention_months);
end $$;

create or replace function hr.chat_setting_save(p_org uuid, p_scope text, p_team boolean, p_files boolean, p_months integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.is_hr_admin(p_org) then raise exception 'Only HR can change chat settings'; end if;
  if p_scope not in ('anyone', 'limited') then raise exception 'Choose who can start chats'; end if;
  if p_months is not null and (p_months < 1 or p_months > 120) then raise exception 'Keep messages for 1 to 120 months, or leave it empty to keep them for ever'; end if;
  insert into hr.chat_setting (org_id, dm_scope, team_groups, allow_files, retention_months, updated_by, updated_at)
  values (p_org, p_scope, coalesce(p_team, false), coalesce(p_files, true), p_months, auth.uid(), now())
  on conflict (org_id) do update set dm_scope = excluded.dm_scope, team_groups = excluded.team_groups, allow_files = excluded.allow_files,
    retention_months = excluded.retention_months, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ============================================================ 5. listing and opening
create or replace function hr._chat_unread_n(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(t.n), 0)::int
  from (select (select count(*) from (select 1 from hr.chat_message x
                                       where x.conv_id = m.conv_id and x.id > m.last_read_id and x.sender_id is distinct from auth.uid() and x.deleted_at is null limit 100) q) as n
          from hr.chat_member m join hr.chat_conv c on c.id = m.conv_id
         where m.user_id = auth.uid() and m.org_id = p_org and c.last_msg_id > m.last_read_id
           and (c.kind <> 'desk' or c.subject_user = auth.uid())) t
  where auth.uid() is not null
$$;

-- unread total, plus (for HR) desk threads waiting for an answer
create or replace function hr.chat_unread(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) then return jsonb_build_object('unread', 0, 'desk', 0); end if;
  return jsonb_build_object('unread', hr._chat_unread_n(p_org),
    'desk', case when hr._chat_hr(p_org) then (select count(*) from hr.chat_conv c
              where c.org_id = p_org and c.kind = 'desk' and c.status = 'open' and c.last_msg_id > 0 and c.last_sender = c.subject_user
                and (c.assigned_to is null or c.assigned_to = auth.uid())) else 0 end);
end $$;

create or replace function hr.chat_inbox(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_ann bigint;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if hr.writable(p_org) then
    if not exists (select 1 from hr.chat_member m join hr.chat_conv c on c.id = m.conv_id where m.user_id = v_me and c.org_id = p_org and c.kind = 'announce') then
      v_ann := hr._chat_conv_get(p_org, 'announce', 'announce', 'HR announcements', null, null, null);
      insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) select c.id, c.org_id, v_me, c.last_msg_id from hr.chat_conv c where c.id = v_ann on conflict do nothing;
    end if;
    if not exists (select 1 from hr.chat_conv c where c.org_id = p_org and c.key = 'sys:' || v_me::text) then perform hr._chat_sys(p_org, v_me); end if;
  end if;
  return jsonb_build_object('me', v_me, 'is_hr', hr._chat_hr(p_org),
    'unread', hr._chat_unread_n(p_org),
    'desk', case when hr._chat_hr(p_org) then (select count(*) from hr.chat_conv c where c.org_id = p_org and c.kind = 'desk' and c.status = 'open' and c.last_msg_id > 0 and c.last_sender = c.subject_user) else 0 end,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind,
               'title', case c.kind when 'direct' then hr._chat_name(p_org, o.user_id) when 'desk' then 'Ask HR' when 'system' then 'Eternity HR' else coalesce(c.title, 'Group') end,
               'status', c.status, 'at', c.last_msg_at,
               'preview', case when lm.id is null then null when lm.deleted_at is not null then 'Message deleted'
                               else coalesce(nullif(left(lm.body, 80), ''), case when lm.att_name is not null then 'File: ' || lm.att_name end) end,
               'unread', un.n) order by (c.kind = 'system') desc, c.last_msg_at desc nulls last, c.created_at desc)
      from hr.chat_member m join hr.chat_conv c on c.id = m.conv_id
      left join lateral (select m2.user_id from hr.chat_member m2 where m2.conv_id = c.id and m2.user_id <> v_me limit 1) o on c.kind = 'direct'
      left join lateral (select x.id, x.body, x.att_name, x.deleted_at from hr.chat_message x where x.conv_id = c.id order by x.id desc limit 1) lm on true
      left join lateral (select count(*) as n from (select 1 from hr.chat_message x where x.conv_id = c.id and x.id > m.last_read_id and x.sender_id is distinct from v_me and x.deleted_at is null limit 100) q) un on true
      where m.user_id = v_me and m.org_id = p_org and (c.kind <> 'desk' or c.subject_user = v_me)), '[]'::jsonb));
end $$;

-- A request shown as a card: what it is, how it stands now, and whether the viewer may decide it right now.
create or replace function hr._chat_card(p_org uuid, p_kind text, p_ref bigint, p_me uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mine bigint := hr.my_employee(p_org); r record; v_title text; v_detail text; v_status text; v_open boolean; v_act boolean := false; v_link text;
begin
  if p_kind = 'leave' then
    select q.employee_id, q.status, q.created_at, e.full_name, t.name as tn, q.from_date, q.to_date, q.days, q.reason into r
      from hr.leave_request q join hr.employee e on e.id = q.employee_id join hr.leave_type t on t.id = q.leave_type_id where q.id = p_ref and q.org_id = p_org;
    if not found then return null; end if;
    v_title := 'Leave request from ' || r.full_name;
    v_detail := r.tn || ', ' || to_char(r.from_date, 'DD Mon YYYY') || case when r.to_date <> r.from_date then ' to ' || to_char(r.to_date, 'DD Mon YYYY') else '' end
                || ' (' || hr._chat_num(r.days) || ' day' || case when r.days = 1 then '' else 's' end || ')'
                || coalesce(' - ' || nullif(left(r.reason, 160), ''), '');
    v_status := r.status; v_open := r.status = 'pending'; v_link := '/approvals';
    v_act := v_open and r.employee_id is distinct from v_mine and coalesce(hr.can_approve(p_org, r.employee_id, r.created_at), false);
  elsif p_kind = 'fix' then
    select q.employee_id, q.status, q.created_at, e.full_name, q.day, q.new_status, q.reason into r
      from hr.regularisation q join hr.employee e on e.id = q.employee_id where q.id = p_ref and q.org_id = p_org;
    if not found then return null; end if;
    v_title := 'Attendance fix from ' || r.full_name;
    v_detail := to_char(r.day, 'DD Mon YYYY') || ': mark ' || r.new_status || coalesce(' - ' || nullif(left(r.reason, 160), ''), '');
    v_status := r.status; v_open := r.status = 'pending'; v_link := '/approvals';
    v_act := v_open and r.employee_id is distinct from v_mine and coalesce(hr.can_approve(p_org, r.employee_id, r.created_at), false);
  elsif p_kind = 'comp_off' then
    select q.employee_id, q.status, q.created_at, e.full_name, q.worked_on, q.days, q.reason into r
      from hr.comp_off q join hr.employee e on e.id = q.employee_id where q.id = p_ref and q.org_id = p_org;
    if not found then return null; end if;
    v_title := 'Comp-off request from ' || r.full_name;
    v_detail := 'Worked on ' || to_char(r.worked_on, 'DD Mon YYYY') || ' (' || hr._chat_num(r.days) || ' day)' || coalesce(' - ' || nullif(left(r.reason, 160), ''), '');
    v_status := r.status; v_open := r.status = 'pending'; v_link := '/approvals';
    v_act := v_open and r.employee_id is distinct from v_mine and coalesce(hr.can_approve(p_org, r.employee_id, r.created_at), false);
  elsif p_kind = 'claim' then
    select q.employee_id, q.status, q.submitted_at, e.full_name, q.purpose, q.total, q.l1_by into r
      from hr.claim q join hr.employee e on e.id = q.employee_id where q.id = p_ref and q.org_id = p_org;
    if not found then return null; end if;
    v_title := 'Expense claim from ' || r.full_name;
    v_detail := r.purpose || ' (' || r.total::text || ')';
    v_status := r.status; v_open := r.status in ('submitted', 'review'); v_link := '/claims/' || p_ref;
    v_act := r.employee_id is distinct from v_mine and (
               (r.status = 'submitted' and coalesce(hr.can_approve(p_org, r.employee_id, r.submitted_at), false))
            or (r.status = 'review' and coalesce(hr.can_edit_records(p_org), false) and r.l1_by is distinct from p_me));
  else
    return null;
  end if;
  return jsonb_build_object('kind', p_kind, 'ref', p_ref, 'status', v_status, 'title', v_title, 'detail', v_detail, 'open', v_open, 'can_act', v_act, 'link', v_link);
end $$;

create or replace function hr._chat_num(n numeric) returns text
language sql immutable set search_path = '' as $$
  select case when n::text like '%.%' then trim(trailing '.' from trim(trailing '0' from n::text)) else n::text end
$$;

create or replace function hr._chat_msg_json(m hr.chat_message, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'rev', m.rev, 'at', m.created_at, 'sender', m.sender_id,
    'name', case when m.sender_id is null then 'Eternity HR' else hr._chat_name(m.org_id, m.sender_id) end,
    'mine', m.sender_id is not distinct from p_me, 'kind', m.kind,
    'deleted', m.deleted_at is not null, 'edited', m.edited_at is not null,
    'body', case when m.deleted_at is null then m.body end,
    'reply', case when m.reply_to is not null then (select jsonb_build_object('id', r.id, 'name', case when r.sender_id is null then 'Eternity HR' else hr._chat_name(r.org_id, r.sender_id) end,
                   'body', case when r.deleted_at is null then left(coalesce(nullif(r.body, ''), r.att_name, ''), 120) end)
                 from hr.chat_message r where r.id = m.reply_to and r.conv_id = m.conv_id) end,
    'att', case when m.att_key is not null and m.deleted_at is null then jsonb_build_object('name', m.att_name, 'type', m.att_type, 'size', m.att_size) end,
    'mention_names', case when cardinality(m.mentions) > 0 then (select jsonb_agg(hr._chat_name(m.org_id, u)) from unnest(m.mentions) u) else '[]'::jsonb end,
    'mentioned_me', p_me = any (m.mentions),
    'link', m.link,
    'card', case when m.kind = 'card' and m.deleted_at is null then hr._chat_card(m.org_id, m.card_kind, m.card_ref, p_me) end,
    'can_edit', m.sender_id is not distinct from p_me and m.kind in ('text', 'file') and m.deleted_at is null and m.created_at > now() - interval '15 minutes')
$$;

-- The ids of the others' read markers in a conversation, for "seen by" lines.
create or replace function hr._chat_reads(p_conv bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(m.last_read_id), '[]'::jsonb) from (select last_read_id from hr.chat_member where conv_id = p_conv and user_id <> auth.uid() limit 200) m
$$;

-- Opens a conversation: its header and the newest messages (or older ones, before a message). Opening marks it read.
create or replace function hr.chat_open(p_org uuid, p_conv bigint, p_before bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c hr.chat_conv; v_me uuid := auth.uid(); v_hr boolean; v_title text; v_other uuid; v_can boolean := true; v_why text; v_read bigint := 0; v_msgs jsonb; v_more boolean; v_max bigint; v_min bigint; v_members integer; v_admin boolean := false;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org;
  if not found or not hr._chat_can_read(p_conv) then raise exception 'This conversation is not available'; end if;
  v_hr := hr._chat_hr(p_org);
  select m.last_read_id into v_read from hr.chat_member m where m.conv_id = c.id and m.user_id = v_me;
  v_read := coalesce(v_read, 0);
  if c.kind = 'direct' then
    select m.user_id into v_other from hr.chat_member m where m.conv_id = c.id and m.user_id <> v_me limit 1;
    v_title := hr._chat_name(p_org, v_other);
    if v_other is null or hr._chat_blocked(p_org, v_me, v_other) then v_can := false; v_why := 'You cannot message this person.'; end if;
  elsif c.kind = 'desk' then v_title := case when c.subject_user = v_me then 'Ask HR' else hr._chat_name(p_org, c.subject_user) end;
  elsif c.kind = 'system' then v_title := 'Eternity HR'; v_can := false; v_why := 'Notices and requests for you appear here. Use the buttons on a request to decide it.';
  elsif c.kind = 'announce' then v_title := 'HR announcements'; v_can := v_hr; v_why := case when not v_hr then 'Only HR can post here.' end;
  else v_title := coalesce(c.title, 'Group'); end if;
  if not hr.writable(p_org) then v_can := false; v_why := 'This organisation is read-only.'; end if;
  select count(*) into v_members from hr.chat_member where conv_id = c.id;
  v_admin := c.kind = 'group' and (hr.can_edit_records(p_org) or exists (select 1 from hr.chat_member m where m.conv_id = c.id and m.user_id = v_me and m.role = 'admin'));

  select coalesce(jsonb_agg(hr._chat_msg_json(m, v_me) order by m.id), '[]'::jsonb), max(m.rev), min(m.id) into v_msgs, v_max, v_min
    from hr.chat_message m where m.id = any (array(select x.id from hr.chat_message x where x.conv_id = c.id and (p_before is null or x.id < p_before) order by x.id desc limit 40));
  v_more := v_min is not null and exists (select 1 from hr.chat_message x where x.conv_id = c.id and x.id < v_min);
  select coalesce(v_max, coalesce((select max(rev) from hr.chat_message where conv_id = c.id), 0)) into v_max;
  if p_before is null then
    begin
      insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) values (c.id, p_org, v_me, c.last_msg_id)
      on conflict (conv_id, user_id) do update set last_read_id = greatest(hr.chat_member.last_read_id, excluded.last_read_id);
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('id', c.id, 'kind', c.kind, 'title', v_title, 'status', c.status, 'is_hr', v_hr,
    'assigned_to', c.assigned_to, 'assigned_name', case when c.assigned_to is not null then hr._chat_name(p_org, c.assigned_to) end,
    'subject_name', case when c.kind = 'desk' then hr._chat_name(p_org, c.subject_user) end, 'mine_desk', c.kind = 'desk' and c.subject_user = v_me,
    'other', v_other, 'blocked_by_me', v_other is not null and exists (select 1 from hr.chat_block b where b.org_id = p_org and b.user_id = v_me and b.blocked_id = v_other),
    'can_post', v_can, 'why_not', v_why, 'can_manage', v_admin, 'members', v_members, 'last_read', v_read,
    'files', (hr._chat_cfg(p_org)).allow_files, 'messages', v_msgs, 'more', coalesce(v_more, false), 'rev', v_max, 'reads', hr._chat_reads(c.id), 'me', v_me);
end $$;

-- One light call every few seconds on the open conversation: what changed since the cursor, the state of the cards on screen, the read markers.
create or replace function hr.chat_poll(p_org uuid, p_conv bigint, p_after bigint, p_cards bigint[] default '{}', p_read boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_msgs jsonb; v_max bigint; v_last bigint; v_cards jsonb; v_status text; v_foreign boolean;
begin
  if not hr._chat_in(p_org) or not hr._chat_can_read(p_conv) then raise exception 'This conversation is not available'; end if;
  select coalesce(jsonb_agg(hr._chat_msg_json(m, v_me) order by m.rev), '[]'::jsonb), max(m.rev), max(m.id), bool_or(m.sender_id is distinct from v_me)
    into v_msgs, v_max, v_last, v_foreign
    from hr.chat_message m where m.id = any (array(select x.id from hr.chat_message x where x.conv_id = p_conv and (x.rev > coalesce(p_after, 0) or x.touched_at > clock_timestamp() - interval '5 seconds') order by x.rev limit 100));
  select coalesce(jsonb_object_agg(x.id::text, hr._chat_card(x.org_id, x.card_kind, x.card_ref, v_me)), '{}'::jsonb) into v_cards
    from hr.chat_message x where x.conv_id = p_conv and x.kind = 'card' and x.id = any (coalesce(p_cards[1:20], '{}'));
  select status into v_status from hr.chat_conv where id = p_conv;
  if p_read and coalesce(v_foreign, false) then
    begin
      update hr.chat_member set last_read_id = greatest(last_read_id, (select c.last_msg_id from hr.chat_conv c where c.id = p_conv)) where conv_id = p_conv and user_id = v_me;
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('messages', v_msgs, 'rev', coalesce(v_max, p_after, 0), 'cards', v_cards, 'status', v_status, 'reads', hr._chat_reads(p_conv));
end $$;

-- ============================================================ 6. sending, editing, deleting
create or replace function hr.chat_send(p_org uuid, p_conv bigint, p_body text, p_reply bigint default null, p_mentions uuid[] default '{}', p_att jsonb default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c hr.chat_conv; v_me uuid := auth.uid(); v_body text := btrim(coalesce(p_body, '')); v_other uuid; v_id bigint; v_ment uuid[]; v_name text; v_kind text := 'text'; v_hr boolean;
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org for update;
  if not found or not hr._chat_can_read(p_conv) then raise exception 'This conversation is not available'; end if;
  v_hr := hr._chat_hr(p_org);
  if c.kind = 'system' then raise exception 'You cannot write in this channel'; end if;
  if c.kind = 'announce' and not v_hr then raise exception 'Only HR can post announcements'; end if;
  if c.kind = 'direct' then
    select m.user_id into v_other from hr.chat_member m where m.conv_id = c.id and m.user_id <> v_me limit 1;
    if v_other is null or hr._chat_blocked(p_org, v_me, v_other) then raise exception 'You cannot message this person'; end if;
  end if;
  if char_length(v_body) > 4000 then raise exception 'A message can be up to 4000 characters'; end if;
  if p_att is not null then
    if not (hr._chat_cfg(p_org)).allow_files then raise exception 'Files are switched off in this organisation'; end if;
    if coalesce(p_att ->> 'key', '') !~ ('^hr/' || p_org::text || '/chat/' || c.id::text || '/[0-9a-f-]{36}\.[a-z0-9]{1,8}$')
       or coalesce(p_att ->> 'type', '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
       or coalesce((p_att ->> 'size')::int, 0) not between 1 and 10485760
       or char_length(coalesce(p_att ->> 'name', '')) not between 1 and 200 then raise exception 'That file cannot be attached'; end if;
    v_kind := 'file';
  elsif v_body = '' then raise exception 'Write a message first'; end if;
  if (select count(*) from hr.chat_message x where x.sender_id = v_me and x.created_at > now() - interval '1 minute') >= 30 then raise exception 'You are sending too fast. Wait a moment.'; end if;
  if p_reply is not null and not exists (select 1 from hr.chat_message x where x.id = p_reply and x.conv_id = c.id) then p_reply := null; end if;
  -- mentions: only people who are in this conversation
  select coalesce(array_agg(distinct u), '{}') into v_ment from unnest(coalesce(p_mentions, '{}')) u
   where u <> v_me and c.kind in ('direct', 'group', 'team') and exists (select 1 from hr.chat_member m where m.conv_id = c.id and m.user_id = u);
  v_ment := v_ment[1:20];
  -- the desk: a reply from HR makes the person a reader only through the desk; an asker's new message reopens it
  if c.kind = 'desk' then
    if c.subject_user = v_me then
      if c.status = 'closed' then update hr.chat_conv set status = 'open', closed_at = null where id = c.id; end if;
    elsif c.assigned_to is null then update hr.chat_conv set assigned_to = v_me where id = c.id;
    end if;
    insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) values (c.id, p_org, v_me, 0) on conflict do nothing;
  elsif c.kind = 'announce' then
    insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) values (c.id, p_org, v_me, 0) on conflict do nothing;
  end if;
  v_id := hr._chat_insert(c.id, v_me, v_kind, v_body, p_reply, v_ment, p_att);
  if array_length(v_ment, 1) > 0 then
    v_name := hr._chat_name(p_org, v_me);
    insert into hr.notification (org_id, user_id, kind, title, link, dedupe_key)
    select p_org, u, 'chat_mention', left(v_name || ' mentioned you in a chat', 160), '/chat?c=' || c.id::text, 'chatm:' || v_id::text
      from unnest(v_ment) u on conflict do nothing;
  end if;
  return v_id;
end $$;

-- Edit your own message within 15 minutes.
create or replace function hr.chat_edit(p_msg bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare m hr.chat_message; v_body text := btrim(coalesce(p_body, ''));
begin
  select * into m from hr.chat_message where id = p_msg for update;
  if not found or not hr._chat_in(m.org_id) or not hr._chat_can_read(m.conv_id) then raise exception 'Message not found'; end if;
  if not hr.writable(m.org_id) then raise exception 'This organisation is read-only'; end if;
  if m.sender_id is distinct from auth.uid() or m.kind not in ('text', 'file') then raise exception 'You can only change your own messages'; end if;
  if m.deleted_at is not null then raise exception 'This message was deleted'; end if;
  if m.created_at < now() - interval '15 minutes' then raise exception 'A message can be changed for 15 minutes after it is sent'; end if;
  if v_body = '' and m.att_key is null then raise exception 'Write a message first'; end if;
  if char_length(v_body) > 4000 then raise exception 'A message can be up to 4000 characters'; end if;
  update hr.chat_message set body = v_body, edited_at = now(), rev = nextval('hr.chat_rev_seq'), touched_at = clock_timestamp() where id = m.id;
end $$;

-- Delete your own message within 15 minutes (HR can remove an announcement at any time). The text is gone; the file is queued for removal.
create or replace function hr.chat_delete(p_msg bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare m hr.chat_message; c hr.chat_conv;
begin
  select * into m from hr.chat_message where id = p_msg for update;
  if not found or not hr._chat_in(m.org_id) or not hr._chat_can_read(m.conv_id) then raise exception 'Message not found'; end if;
  if not hr.writable(m.org_id) then raise exception 'This organisation is read-only'; end if;
  select * into c from hr.chat_conv where id = m.conv_id;
  if m.deleted_at is not null then return null; end if;
  if not ((m.sender_id is not distinct from auth.uid() and m.kind in ('text', 'file') and m.created_at >= now() - interval '15 minutes')
          or (c.kind = 'announce' and hr._chat_hr(m.org_id))) then
    raise exception 'A message can be deleted for 15 minutes after it is sent';
  end if;
  update hr.chat_message set deleted_at = now(), body = '', att_key = null, att_name = null, att_type = null, att_size = null,
         rev = nextval('hr.chat_rev_seq'), touched_at = clock_timestamp() where id = m.id;
  if m.att_key is not null then
    insert into hr.storage_purge (org_id, storage_key, kind, not_before) values (m.org_id, m.att_key, 'delete', now())
    on conflict (storage_key) do update set kind = 'delete', not_before = now();
  end if;
  return m.att_key;
end $$;

-- The stored file of a message, for a member who may read the conversation.
create or replace function hr.chat_file(p_msg bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m hr.chat_message;
begin
  select * into m from hr.chat_message where id = p_msg;
  if not found or not hr._chat_in(m.org_id) or not hr._chat_can_read(m.conv_id) or m.att_key is null or m.deleted_at is not null then raise exception 'File not found'; end if;
  return jsonb_build_object('key', m.att_key, 'name', m.att_name, 'type', m.att_type);
end $$;

-- Before an upload: may this person attach a file to this conversation? Gives the folder the file must go in.
create or replace function hr.chat_attach_ok(p_org uuid, p_conv bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c hr.chat_conv;
begin
  if not hr._chat_in(p_org) or not hr.writable(p_org) or not hr._chat_can_read(p_conv) then return false; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org;
  if not found or c.kind = 'system' or (c.kind = 'announce' and not hr._chat_hr(p_org)) then return false; end if;
  return (hr._chat_cfg(p_org)).allow_files;
end $$;

-- ============================================================ 7. Ask HR desk (for HR)
create or replace function hr.chat_desk_inbox(p_org uuid, p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) or not hr._chat_hr(p_org) then raise exception 'Only HR can open the desk'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', hr._chat_name(p_org, c.subject_user), 'status', c.status, 'assigned_to', c.assigned_to,
           'assigned_name', case when c.assigned_to is not null then hr._chat_name(p_org, c.assigned_to) end, 'at', c.last_msg_at,
           'waiting', c.last_sender is not distinct from c.subject_user, 'mine', c.assigned_to = auth.uid(),
           'preview', (select case when x.deleted_at is not null then 'Message deleted' else coalesce(nullif(left(x.body, 80), ''), 'File: ' || x.att_name) end
                         from hr.chat_message x where x.conv_id = c.id order by x.id desc limit 1))
           order by (c.last_sender is not distinct from c.subject_user) desc, c.last_msg_at desc)
    from (select * from hr.chat_conv d where d.org_id = p_org and d.kind = 'desk' and d.last_msg_id > 0 and (p_status = 'all' or d.status = p_status)
           order by d.last_msg_at desc limit 200) c), '[]'::jsonb);
end $$;

-- assign, close, reopen
create or replace function hr.chat_desk_set(p_org uuid, p_conv bigint, p_action text, p_user uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.chat_conv; v_me uuid := auth.uid();
begin
  if not hr._chat_in(p_org) or not hr._chat_hr(p_org) then raise exception 'Only HR can do this'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org and kind = 'desk' for update;
  if not found then raise exception 'Conversation not found'; end if;
  if p_action = 'assign' then
    if p_user is not null and not exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = p_user and g.role in ('hr_head', 'hr_exec')) then
      raise exception 'Choose someone from the HR team'; end if;
    update hr.chat_conv set assigned_to = p_user where id = c.id;
  elsif p_action = 'close' then
    update hr.chat_conv set status = 'closed', closed_at = now(), assigned_to = coalesce(assigned_to, v_me) where id = c.id;
    perform hr._chat_insert(c.id, null, 'notice', 'HR closed this conversation. Write again to reopen it.');
  elsif p_action = 'reopen' then
    update hr.chat_conv set status = 'open', closed_at = null where id = c.id;
  else raise exception 'Unknown action'; end if;
end $$;

create or replace function hr.chat_hr_team(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) or not hr._chat_hr(p_org) then raise exception 'Only HR can see this'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user', g.user_id, 'name', hr._chat_name(p_org, g.user_id)) order by hr._chat_name(p_org, g.user_id))
                     from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec')), '[]'::jsonb);
end $$;

-- ============================================================ 8. groups and team groups
create or replace function hr.chat_group_create(p_org uuid, p_title text, p_members uuid[]) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id bigint; v_title text := btrim(coalesce(p_title, ''));
begin
  if not hr._chat_in(p_org) or not hr.can_edit_records(p_org) then raise exception 'Only HR can make groups'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if v_title = '' or char_length(v_title) > 120 then raise exception 'Give the group a name (up to 120 characters)'; end if;
  insert into hr.chat_conv (org_id, kind, key, title, created_by) values (p_org, 'group', 'group:' || gen_random_uuid()::text, v_title, v_me) returning id into v_id;
  insert into hr.chat_member (conv_id, org_id, user_id, role) values (v_id, p_org, v_me, 'admin');
  insert into hr.chat_member (conv_id, org_id, user_id)
  select v_id, p_org, e.user_id from hr.employee e
   where e.org_id = p_org and e.user_id = any (coalesce(p_members, '{}')) and e.status <> 'left' and e.user_id <> v_me
  on conflict do nothing;
  perform hr._chat_insert(v_id, null, 'notice', 'Group made by ' || hr._chat_name(p_org, v_me) || '.');
  return v_id;
end $$;

create or replace function hr.chat_group_update(p_org uuid, p_conv bigint, p_title text, p_add uuid[], p_remove uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.chat_conv; v_me uuid := auth.uid();
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org and kind = 'group' for update;
  if not found then raise exception 'Group not found'; end if;
  if not (hr.can_edit_records(p_org) or exists (select 1 from hr.chat_member m where m.conv_id = c.id and m.user_id = v_me and m.role = 'admin')) then
    raise exception 'Only HR or a group admin can change this group'; end if;
  if p_title is not null and btrim(p_title) <> '' then update hr.chat_conv set title = left(btrim(p_title), 120) where id = c.id; end if;
  if coalesce(array_length(p_add, 1), 0) > 0 then
    insert into hr.chat_member (conv_id, org_id, user_id, last_read_id)
    select c.id, p_org, e.user_id, c.last_msg_id from hr.employee e where e.org_id = p_org and e.user_id = any (p_add) and e.status <> 'left' on conflict do nothing;
  end if;
  if coalesce(array_length(p_remove, 1), 0) > 0 then
    delete from hr.chat_member where conv_id = c.id and user_id = any (p_remove) and role <> 'admin';
  end if;
end $$;

create or replace function hr.chat_members(p_org uuid, p_conv bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) or not hr._chat_can_read(p_conv) then raise exception 'This conversation is not available'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user', m.user_id, 'name', hr._chat_name(p_org, m.user_id), 'role', m.role) order by hr._chat_name(p_org, m.user_id))
                     from (select * from hr.chat_member where conv_id = p_conv limit 300) m), '[]'::jsonb);
end $$;

-- Team groups from the people tree: one group per department, one per manager (the manager and their direct reports).
create or replace function hr.chat_sync_teams(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0;
begin
  if not hr._chat_in(p_org) or not hr.is_hr_admin(p_org) then raise exception 'Only HR can update team groups'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if not (hr._chat_cfg(p_org)).team_groups then raise exception 'Switch team groups on first'; end if;
  create temp table _tg on commit drop as
    select 'team:d:' || d.id as key, d.name as title, e.user_id from hr.department d join hr.employee e on e.department_id = d.id and e.org_id = p_org and e.user_id is not null and e.status <> 'left' where d.org_id = p_org
    union
    select 'team:m:' || mg.id, mg.full_name || '''s team', u from hr.employee mg
      join lateral (select mg.user_id as u where mg.user_id is not null union select r.user_id from hr.employee r where r.manager_id = mg.id and r.status <> 'left' and r.user_id is not null) uu on true
     where mg.org_id = p_org and mg.status <> 'left' and exists (select 1 from hr.employee r where r.manager_id = mg.id and r.status <> 'left' and r.user_id is not null);
  insert into hr.chat_conv (org_id, kind, key, title)
  select distinct p_org, 'team', t.key, left(t.title, 120) from _tg t on conflict (org_id, key) do update set title = excluded.title;
  insert into hr.chat_member (conv_id, org_id, user_id, last_read_id)
  select c.id, p_org, t.user_id, c.last_msg_id from _tg t join hr.chat_conv c on c.org_id = p_org and c.key = t.key on conflict do nothing;
  delete from hr.chat_member m using hr.chat_conv c
   where m.conv_id = c.id and c.org_id = p_org and c.kind = 'team'
     and not exists (select 1 from _tg t where t.key = c.key and t.user_id = m.user_id);
  select count(*) into v_n from hr.chat_conv where org_id = p_org and kind = 'team';
  drop table if exists _tg;
  return v_n;
end $$;

-- ============================================================ 9. block, report, export
create or replace function hr.chat_block(p_org uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) then raise exception 'You cannot open chat here'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'Choose someone else'; end if;
  if p_on then insert into hr.chat_block (org_id, user_id, blocked_id) values (p_org, auth.uid(), p_user) on conflict do nothing;
  else delete from hr.chat_block where org_id = p_org and user_id = auth.uid() and blocked_id = p_user; end if;
end $$;

-- A report carries only the reported message, which the reporter chooses to share with HR. HR does not get the rest of the chat.
create or replace function hr.chat_report(p_org uuid, p_msg bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m hr.chat_message; v_id bigint; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into m from hr.chat_message where id = p_msg and org_id = p_org;
  if not found or not hr._chat_in(p_org) or not hr._chat_can_read(m.conv_id) then raise exception 'Message not found'; end if;
  if v_reason = '' or char_length(v_reason) > 500 then raise exception 'Say what is wrong (up to 500 characters)'; end if;
  if m.sender_id is null or m.sender_id = auth.uid() then raise exception 'You cannot report this message'; end if;
  insert into hr.chat_report (org_id, conv_id, message_id, reporter_id, reported_id, reason, snapshot)
  values (p_org, m.conv_id, m.id, auth.uid(), m.sender_id, v_reason, left(case when m.deleted_at is null then m.body end, 1000)) returning id into v_id;
  insert into hr.notification (org_id, user_id, kind, title, link, dedupe_key)
  select p_org, g.user_id, 'chat_report', 'A chat message was reported', '/chat/settings', 'chatr:' || v_id::text || ':' || g.user_id::text
    from hr.role_grant g where g.org_id = p_org and g.role = 'hr_head' on conflict do nothing;
  return v_id;
end $$;

create or replace function hr.chat_reports(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) or not hr._chat_hr(p_org) then raise exception 'Only HR can see reports'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'at', r.created_at, 'status', r.status, 'reason', r.reason, 'text', r.snapshot,
            'reporter', hr._chat_name(p_org, r.reporter_id), 'reported', case when r.reported_id is not null then hr._chat_name(p_org, r.reported_id) end) order by r.created_at desc)
    from (select * from hr.chat_report x where x.org_id = p_org order by x.created_at desc limit 100) r), '[]'::jsonb);
end $$;

create or replace function hr.chat_report_seen(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._chat_in(p_org) or not hr._chat_hr(p_org) then raise exception 'Only HR can do this'; end if;
  update hr.chat_report set status = 'seen' where id = p_id and org_id = p_org;
end $$;

-- A conversation's messages for the people in it.
create or replace function hr.chat_export(p_org uuid, p_conv bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c hr.chat_conv; v_rows jsonb; v_title text;
begin
  if not hr._chat_in(p_org) or not hr._chat_can_read(p_conv) then raise exception 'This conversation is not available'; end if;
  select * into c from hr.chat_conv where id = p_conv and org_id = p_org;
  v_title := case c.kind when 'direct' then 'Chat with ' || hr._chat_name(p_org, (select m.user_id from hr.chat_member m where m.conv_id = c.id and m.user_id <> auth.uid() limit 1))
                         when 'desk' then 'Ask HR' when 'system' then 'Eternity HR' else coalesce(c.title, 'Group') end;
  select coalesce(jsonb_agg(jsonb_build_object('at', x.created_at, 'name', case when x.sender_id is null then 'Eternity HR' else hr._chat_name(p_org, x.sender_id) end,
           'text', case when x.deleted_at is not null then '(deleted)' else x.body end, 'file', x.att_name) order by x.id), '[]'::jsonb) into v_rows
    from (select * from hr.chat_message where conv_id = p_conv order by id limit 20000) x;
  perform hr.log_export(p_org, 'chat conversation', jsonb_array_length(v_rows));
  return jsonb_build_object('title', v_title, 'rows', v_rows);
end $$;

-- ============================================================ 10. retention
create or replace function hr._chat_purge_org(p_org uuid, p_months integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if p_months is null then return 0; end if;
  with old as (select id, att_key, org_id from hr.chat_message where org_id = p_org and created_at < now() - make_interval(months => p_months) order by id limit 5000),
  q as (insert into hr.storage_purge (org_id, storage_key, kind, not_before) select o.org_id, o.att_key, 'delete', now() from old o where o.att_key is not null
        on conflict (storage_key) do update set kind = 'delete', not_before = now() returning 1),
  d as (delete from hr.chat_message m using old where m.id = old.id returning 1)
  select count(*) into v_n from d;
  delete from hr.chat_report where org_id = p_org and created_at < now() - make_interval(months => p_months);
  return v_n;
end $$;

create or replace function hr.chat_purge_now(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.is_hr_admin(p_org) then raise exception 'Only HR can clear old messages'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  return hr._chat_purge_org(p_org, (hr._chat_cfg(p_org)).retention_months);
end $$;

create or replace function hr.chat_purge_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in select org_id, retention_months from hr.chat_setting where retention_months is not null loop
    v_n := v_n + hr._chat_purge_org(r.org_id, r.retention_months);
  end loop;
  return v_n;
end $$;

-- ============================================================ 11. cards and notices from "Eternity HR"
-- A card for a request, to everyone who decides it.
create or replace function hr._chat_cards_for(p_org uuid, p_kind text, p_ref bigint, p_emp bigint, p_users uuid[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid; v_conv bigint; v_body text;
begin
  select (case p_kind when 'leave' then 'Leave request from ' when 'fix' then 'Attendance fix from ' when 'comp_off' then 'Comp-off request from ' else 'Expense claim from ' end) || e.full_name
    into v_body from hr.employee e where e.id = p_emp;
  for u in select x from unnest(coalesce(p_users, (select array_agg(a) from hr._approver_users(p_org, p_emp) a))) x loop
    v_conv := hr._chat_sys(p_org, u);
    perform hr._chat_insert(v_conv, null, 'card', coalesce(v_body, 'Request'), null, '{}', null, p_kind, p_ref, '/approvals');
  end loop;
end $$;

-- A short notice from Eternity HR in one person's own channel.
create or replace function hr._chat_notice(p_org uuid, p_user uuid, p_body text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._chat_insert(hr._chat_sys(p_org, p_user), null, 'notice', left(p_body, 400), null, '{}', null, null, null, p_link);
end $$;

-- Notices follow the bell: leave decided, payslip ready, interview set up. Requests waiting for approval become cards.
create or replace function hr.zz_chat_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_parts text[]; v_kind text; v_emp bigint;
begin
  begin
    if coalesce(current_setting('hr.quiet', true), '') = 'on' or not new.in_app then return null; end if;
    if new.kind in ('leave_decided', 'payslip_published', 'interview_scheduled') then
      perform hr._chat_notice(new.org_id, new.user_id, new.title || coalesce(' - ' || new.body, ''), new.link);
    elsif new.kind = 'approval_pending' and new.dedupe_key like 'new:%:%' then
      v_parts := string_to_array(new.dedupe_key, ':');
      v_kind := case v_parts[2] when 'leave_request' then 'leave' when 'regularisation' then 'fix' when 'comp_off' then 'comp_off' end;
      if v_kind is not null and v_parts[3] ~ '^[0-9]+$' then
        v_emp := case v_kind when 'leave' then (select employee_id from hr.leave_request where id = v_parts[3]::bigint)
                              when 'fix' then (select employee_id from hr.regularisation where id = v_parts[3]::bigint)
                              else (select employee_id from hr.comp_off where id = v_parts[3]::bigint) end;
        if v_emp is not null then perform hr._chat_cards_for(new.org_id, v_kind, v_parts[3]::bigint, v_emp, array[new.user_id]); end if;
      end if;
    end if;
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists zz_chat_notification on hr.notification;
create trigger zz_chat_notification after insert on hr.notification for each row execute function hr.zz_chat_notification();

-- Expense claims: a card to the approver when submitted, and to HR when it needs the second approval.
create or replace function hr.zz_chat_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if coalesce(current_setting('hr.quiet', true), '') = 'on' then return null; end if;
    if new.status = 'submitted' and old.status is distinct from 'submitted' then
      perform hr._chat_cards_for(new.org_id, 'claim', new.id, new.employee_id);
    elsif new.status = 'review' and old.status is distinct from 'review' then
      perform hr._chat_cards_for(new.org_id, 'claim', new.id, new.employee_id,
        (select array_agg(u) from hr._hr_users(new.org_id) u where u is distinct from new.l1_by and u is distinct from (select e.user_id from hr.employee e where e.id = new.employee_id)));
    end if;
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists zz_chat_claim on hr.claim;
create trigger zz_chat_claim after update of status on hr.claim for each row execute function hr.zz_chat_claim();

-- ============================================================ 12. functions: access
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'hr' and (p.proname like 'chat\_%' or p.proname like '\_chat\_%' or p.proname = 'zz_chat_notification' or p.proname = 'zz_chat_claim') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  -- what the app calls as the signed-in person
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'hr' and p.proname in ('chat_start_direct', 'chat_people', 'chat_desk_open', 'chat_setting_get', 'chat_setting_save', 'chat_unread', 'chat_inbox',
             'chat_open', 'chat_poll', 'chat_send', 'chat_edit', 'chat_delete', 'chat_file', 'chat_attach_ok', 'chat_desk_inbox', 'chat_desk_set', 'chat_hr_team',
             'chat_group_create', 'chat_group_update', 'chat_members', 'chat_sync_teams', 'chat_block', 'chat_report', 'chat_reports', 'chat_report_seen', 'chat_export', 'chat_purge_now') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- row security calls these as the signed-in person
  grant execute on function hr._chat_can_read(bigint) to authenticated;
end $$;

-- ============================================================ 13. the bell counts unread chat
create or replace function hr.my_bell(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'unread', (select count(*) from (select 1 from hr.notification n where n.user_id = auth.uid() and n.org_id = p_org and n.in_app and n.read_at is null and n.kind <> 'chat_mention' limit 100) q),
    'chat', hr._chat_unread_n(p_org),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc, n.id desc)
                       from (select * from hr.notification n where n.user_id = auth.uid() and n.org_id = p_org and n.in_app
                             order by n.created_at desc, n.id desc limit 8) n), '[]'::jsonb))
  where auth.uid() is not null
$$;

-- ============================================================ 14. nightly purge
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hr-chat-purge';
    perform cron.schedule('hr-chat-purge', '50 20 * * *', 'select hr.chat_purge_all();');
  end if;
exception when others then raise notice 'chat purge job not scheduled: %', sqlerrm;
end $$;

-- ============================================================ 15. demo: a few sample conversations
-- Seeds direct rows (no rate limits, no session): the demo people talk about things the demo already has.
create or replace function hr._demo_chat(p_org uuid, p_owner uuid, p_head uuid, p_exec uuid, p_mgr uuid, p_tea uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c bigint; v_dm bigint; v_g bigint; v_d bigint; v_ann bigint; r record; v_m bigint;
begin
  -- announcements
  v_ann := hr._chat_conv_get(p_org, 'announce', 'announce', 'HR announcements', null, null, null);
  insert into hr.chat_member (conv_id, org_id, user_id, last_read_id) select v_ann, p_org, u, 0 from unnest(array[p_owner, p_head, p_exec, p_mgr, p_tea]) u on conflict do nothing;
  perform hr._chat_insert(v_ann, p_head, 'text', 'Welcome to Eternity HR chat. Payslips for last month are out. Leave and attendance requests reach your manager here as well as in Approvals.');
  perform hr._chat_insert(v_ann, p_exec, 'text', 'The school is closed on Friday for the annual day. Staff on duty, please check the roster.');
  -- the teacher asks HR
  v_d := hr._chat_conv_get(p_org, 'desk', 'desk:' || p_tea::text, 'Ask HR', p_tea, p_tea, array[p_tea]);
  perform hr._chat_insert(v_d, p_tea, 'text', 'Hello, can I get an experience letter for my bank loan? Which form do I use?');
  perform hr._chat_insert(v_d, p_exec, 'text', 'Yes, of course. Write the purpose and the date you need it by; we will issue it within two working days.');
  perform hr._chat_insert(v_d, p_tea, 'text', 'Needed by next Friday, for the bank. Thank you.');
  update hr.chat_conv set assigned_to = p_exec where id = v_d;
  -- manager and teacher, one to one
  v_dm := hr._chat_conv_get(p_org, 'direct', 'dm:' || least(p_mgr::text, p_tea::text) || ':' || greatest(p_mgr::text, p_tea::text), null, null, p_mgr, array[p_mgr, p_tea]);
  perform hr._chat_insert(v_dm, p_mgr, 'text', 'Please send me the Class 8 science fair plan before Thursday.');
  perform hr._chat_insert(v_dm, p_tea, 'text', 'Sure, I will share it tomorrow morning.');
  v_m := hr._chat_insert(v_dm, p_mgr, 'text', 'Thanks. Also check the lab roster for next week.');
  -- a group made by HR
  v_g := hr._chat_conv_get(p_org, 'group', 'group:demo-annual-day', 'Annual day team', null, p_head, array[p_head, p_exec, p_mgr, p_tea]);
  update hr.chat_member set role = 'admin' where conv_id = v_g and user_id = p_head;
  perform hr._chat_insert(v_g, p_head, 'text', 'This group plans the annual day. Please post your duty swaps here.');
  perform hr._chat_insert(v_g, p_mgr, 'text', 'Rehearsal is on Wednesday after school. Stage setup starts at 3 pm.');
  -- everyone gets their own notices channel, with a card for each request they can decide
  for r in select u from unnest(array[p_owner, p_head, p_exec, p_mgr, p_tea]) u loop
    v_c := hr._chat_sys(p_org, r.u);
  end loop;
  perform hr._chat_notice(p_org, p_tea, 'Your payslip for last month is ready', '/payslips');
  for r in select 'leave' as k, q.id, q.employee_id from hr.leave_request q where q.org_id = p_org and q.status = 'pending'
           union all select 'fix', q.id, q.employee_id from hr.regularisation q where q.org_id = p_org and q.status = 'pending'
           union all select 'comp_off', q.id, q.employee_id from hr.comp_off q where q.org_id = p_org and q.status = 'pending'
           union all select 'claim', q.id, q.employee_id from hr.claim q where q.org_id = p_org and q.status = 'submitted' loop
    perform hr._chat_cards_for(p_org, r.k, r.id, r.employee_id);
  end loop;
  -- everything is read except the last message of each conversation, so the demo opens with a few unread
  update hr.chat_member m set last_read_id = (select coalesce(max(x.id), 0) from hr.chat_message x where x.conv_id = m.conv_id and x.id < (select max(y.id) from hr.chat_message y where y.conv_id = m.conv_id))
   where m.org_id = p_org and m.conv_id in (v_ann, v_dm, v_g, v_d);
end $$;
revoke all on function hr._demo_chat(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.patch_fn('hr.demo_rebuild()',
  $q$  perform set_config('hr.quiet', 'off', true);
  perform hr._demo_as(null);
  select jsonb_build_object('org', o,$q$,
  $q$  -- 0313 demo chat: announcements, a desk thread, a one-to-one, a group and the approval cards
  perform hr._demo_chat(o, u_owner, u_head, u_exec, u_mgr, u_tea);
  perform set_config('hr.quiet', 'off', true);
  perform hr._demo_as(null);
  select jsonb_build_object('org', o,$q$,
  '-- 0313 demo chat');

notify pgrst, 'reload schema';
commit;
