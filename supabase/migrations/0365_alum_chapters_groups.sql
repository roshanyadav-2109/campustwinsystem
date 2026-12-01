-- Eternity Alumni, package C (1/3): chapters, batch groups and the moderated group wall.
--
-- Chapters are city, country, batch, programme, interest or campus groups. Batch groups are made from the member records
-- (set-based, or lazily for the one alumnus who opens the page). Members join (open) or ask to join (approval); chapter
-- admins (office-granted scope, or an alumnus made admin of that chapter) decide. The wall holds posts, comments and
-- announcements; members report posts, three different reports hold a post for review; moderators and chapter admins
-- hide, restore or pin. All writes go through functions that derive the org from the row and check the role.
-- Every table gets the audit trail from package A's event trigger (and is attached explicitly below as well).
begin;

create table if not exists alum.chapter (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  kind          text not null check (kind in ('city', 'country', 'batch', 'programme', 'interest', 'campus')),
  parent_id     bigint,
  description   text check (description is null or char_length(description) <= 2000),
  join_policy   text not null default 'open' check (join_policy in ('open', 'approval')),
  batch_year    smallint check (batch_year is null or batch_year between 1900 and 2100),
  programme     text check (programme is null or char_length(programme) <= 120),
  status        text not null default 'active' check (status in ('active', 'archived')),
  auto_created  boolean not null default false,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, parent_id) references alum.chapter (org_id, id) on delete set null (parent_id)
);
create unique index if not exists chapter_org_name on alum.chapter (org_id, lower(name));
create unique index if not exists chapter_org_batch on alum.chapter (org_id, batch_year) where kind = 'batch' and programme is null;
create index if not exists chapter_org_kind on alum.chapter (org_id, kind, status);

create table if not exists alum.chapter_member (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  chapter_id  bigint not null,
  member_id   bigint not null,
  role        text not null default 'member' check (role in ('member', 'admin')),
  status      text not null default 'active' check (status in ('active', 'pending', 'left', 'removed')),
  joined_at   timestamptz not null default now(),
  primary key (chapter_id, member_id),
  foreign key (org_id, chapter_id) references alum.chapter (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists chapter_member_member on alum.chapter_member (org_id, member_id, status);
create index if not exists chapter_member_chapter on alum.chapter_member (org_id, chapter_id, status);

create table if not exists alum.group_post (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  chapter_id   bigint not null,
  member_id    bigint,
  parent_id    bigint,
  kind         text not null default 'post' check (kind in ('post', 'announcement')),
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  pinned       boolean not null default false,
  status       text not null default 'visible' check (status in ('visible', 'held', 'hidden', 'removed')),
  hidden_reason text check (hidden_reason is null or char_length(hidden_reason) <= 300),
  hidden_by    uuid,
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, chapter_id) references alum.chapter (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete set null (member_id),
  foreign key (org_id, parent_id) references alum.group_post (org_id, id) on delete cascade
);
create index if not exists group_post_feed on alum.group_post (chapter_id, parent_id, pinned desc, id desc);
create index if not exists group_post_member on alum.group_post (org_id, member_id, created_at desc);
create index if not exists group_post_status on alum.group_post (org_id, status) where status in ('held', 'hidden');

create table if not exists alum.group_report (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  post_id      bigint not null,
  reporter_id  bigint not null,
  reason       text not null check (char_length(btrim(reason)) between 1 and 300),
  status       text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  handled_by   uuid,
  handled_at   timestamptz,
  created_at   timestamptz not null default now(),
  unique (post_id, reporter_id),
  foreign key (org_id, post_id) references alum.group_post (org_id, id) on delete cascade,
  foreign key (org_id, reporter_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists group_report_open on alum.group_report (org_id, status) where status = 'open';

-- ------------------------------------------------------------------ who may do what
-- Office admin, a chapter admin whose scope names this chapter (or its batch year), or an alumnus made admin of the chapter.
create or replace function alum._chapter_admin(p_org uuid, p_chapter bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    alum.has_role(p_org, 'office_admin')
    or exists (select 1 from alum.chapter c where c.org_id = p_org and c.id = p_chapter and alum.scope_ok(p_org, c.id, c.batch_year::int))
    or exists (select 1 from alum.chapter_member cm where cm.org_id = p_org and cm.chapter_id = p_chapter
               and cm.member_id = alum.my_member(p_org) and cm.role = 'admin' and cm.status = 'active'), false)
$$;

create or replace function alum._chapter_active(p_org uuid, p_chapter bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.chapter_member cm where cm.org_id = p_org and cm.chapter_id = p_chapter
                 and cm.member_id = alum.my_member(p_org) and cm.status = 'active')
$$;

-- ------------------------------------------------------------------ row security (writes go through the functions)
alter table alum.chapter enable row level security;
alter table alum.chapter_member enable row level security;
alter table alum.group_post enable row level security;
alter table alum.group_report enable row level security;

drop policy if exists chapter_read on alum.chapter;
create policy chapter_read on alum.chapter for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists chapter_ins on alum.chapter;
create policy chapter_ins on alum.chapter for insert to authenticated with check (alum.has_role(org_id, 'office_admin'));
drop policy if exists chapter_upd on alum.chapter;
create policy chapter_upd on alum.chapter for update to authenticated
  using (alum._chapter_admin(org_id, id)) with check (alum._chapter_admin(org_id, id));
drop policy if exists chapter_del on alum.chapter;
create policy chapter_del on alum.chapter for delete to authenticated using (alum.has_role(org_id, 'office_admin'));

drop policy if exists chapter_member_read on alum.chapter_member;
create policy chapter_member_read on alum.chapter_member for select to authenticated
  using (member_id = alum.my_member(org_id) or alum.is_office(org_id) or alum._chapter_admin(org_id, chapter_id));

drop policy if exists group_post_read on alum.group_post;
create policy group_post_read on alum.group_post for select to authenticated using (
  member_id = alum.my_member(org_id) or alum.is_office(org_id) or alum._chapter_admin(org_id, chapter_id)
  or (status = 'visible' and alum._chapter_active(org_id, chapter_id)));

drop policy if exists group_report_read on alum.group_report;
create policy group_report_read on alum.group_report for select to authenticated
  using (alum.has_role(org_id, 'moderator') or alum.is_staff(org_id)
         or exists (select 1 from alum.group_post p where p.org_id = group_report.org_id and p.id = group_report.post_id and alum._chapter_admin(p.org_id, p.chapter_id)));

grant select on alum.chapter, alum.chapter_member, alum.group_post, alum.group_report to authenticated;
grant insert, update, delete on alum.chapter to authenticated;
grant all on alum.chapter, alum.chapter_member, alum.group_post, alum.group_report to service_role;

-- ------------------------------------------------------------------ batch groups
-- One alumnus: make sure their batch group exists and they are in it (a person who left stays out).
create or replace function alum.chapter_sync_me(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_year smallint; v_c bigint;
begin
  if v_m is null then return; end if;
  select m.batch_year into v_year from alum.member m where m.org_id = p_org and m.id = v_m;
  if v_year is null then return; end if;
  insert into alum.chapter (org_id, name, kind, batch_year, join_policy, auto_created, created_by)
  values (p_org, 'Batch of ' || v_year, 'batch', v_year, 'open', true, null)
  on conflict do nothing;
  select c.id into v_c from alum.chapter c where c.org_id = p_org and c.kind = 'batch' and c.batch_year = v_year and c.programme is null;
  if v_c is not null then
    insert into alum.chapter_member (org_id, chapter_id, member_id) values (p_org, v_c, v_m) on conflict do nothing;
  end if;
end $$;

-- The office: every batch year that has verified alumni gets a group; every verified alumnus is put in theirs.
create or replace function alum.chapter_sync_batches(p_org uuid) returns table (chapters_made int, members_added int)
language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only an office admin can do this'; end if;
  with ins as (
    insert into alum.chapter (org_id, name, kind, batch_year, join_policy, auto_created, created_by)
    select p_org, 'Batch of ' || y.batch_year, 'batch', y.batch_year, 'open', true, auth.uid()
    from (select distinct m.batch_year from alum.member m where m.org_id = p_org and m.status = 'verified' and m.batch_year is not null) y
    on conflict do nothing returning 1)
  select count(*) into a from ins;
  with ins as (
    insert into alum.chapter_member (org_id, chapter_id, member_id)
    select p_org, c.id, m.id from alum.member m
    join alum.chapter c on c.org_id = m.org_id and c.kind = 'batch' and c.programme is null and c.batch_year = m.batch_year
    where m.org_id = p_org and m.status = 'verified'
    on conflict do nothing returning 1)
  select count(*) into b from ins;
  return query select a, b;
end $$;

-- ------------------------------------------------------------------ chapters: overview, join, decide
create or replace function alum.chapter_overview(p_org uuid)
returns table (id bigint, name text, kind text, description text, join_policy text, batch_year smallint, status text, members bigint, my_status text, my_role text)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select c.id, c.name, c.kind, c.description, c.join_policy, c.batch_year, c.status,
           (select count(*) from alum.chapter_member x where x.org_id = c.org_id and x.chapter_id = c.id and x.status = 'active'),
           me.status, me.role
    from alum.chapter c
    left join alum.chapter_member me on me.chapter_id = c.id and me.member_id = v_m
    where c.org_id = p_org and (c.status = 'active' or alum.is_office(p_org))
    order by (me.status = 'active') desc nulls last, c.kind, c.batch_year desc nulls last, c.name
    limit 500;
end $$;

create or replace function alum.chapter_join(p_chapter bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare c alum.chapter; v_m bigint; v_st text;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null or c.status <> 'active' then raise exception 'That group is not open'; end if;
  v_m := alum.my_member(c.org_id);
  if v_m is null then raise exception 'Only verified alumni can join groups'; end if;
  v_st := case when c.join_policy = 'open' then 'active' else 'pending' end;
  insert into alum.chapter_member (org_id, chapter_id, member_id, status) values (c.org_id, c.id, v_m, v_st)
  on conflict (chapter_id, member_id) do update set status = case when alum.chapter_member.status = 'active' then 'active' else excluded.status end,
    joined_at = case when alum.chapter_member.status = 'active' then alum.chapter_member.joined_at else now() end
    where alum.chapter_member.status in ('left', 'pending') ;
  select status into v_st from alum.chapter_member where chapter_id = c.id and member_id = v_m;
  if v_st = 'removed' then raise exception 'You cannot join this group'; end if;
  return v_st;
end $$;

create or replace function alum.chapter_leave(p_chapter bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c alum.chapter;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null then return; end if;
  update alum.chapter_member set status = 'left', role = 'member'
  where chapter_id = c.id and member_id = alum.my_member(c.org_id) and status in ('active', 'pending');
end $$;

-- approve | reject | remove | make_admin | make_member
create or replace function alum.chapter_member_action(p_chapter bigint, p_member bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare c alum.chapter;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null then raise exception 'Group not found'; end if;
  if not alum._chapter_admin(c.org_id, c.id) then raise exception 'You do not manage this group'; end if;
  if p_action in ('make_admin', 'make_member') and not (alum.has_role(c.org_id, 'office_admin') or alum.scope_ok(c.org_id, c.id, c.batch_year::int)) then
    raise exception 'Only the office or an assigned chapter admin can change admins';
  end if;
  update alum.chapter_member set
    status = case p_action when 'approve' then 'active' when 'reject' then 'removed' when 'remove' then 'removed' else status end,
    role = case p_action when 'make_admin' then 'admin' when 'make_member' then 'member' when 'remove' then 'member' else role end
  where chapter_id = c.id and member_id = p_member and p_action in ('approve', 'reject', 'remove', 'make_admin', 'make_member')
    and (p_action <> 'make_admin' or status = 'active');
  if not found then raise exception 'Nothing changed'; end if;
  if p_action = 'approve' then perform alum.notify(c.org_id, p_member, 'chapter_approved', c.id::text); end if;
end $$;

-- Roster for the group: names the alumnus allows (directory listing on), everyone for chapter admins and the office.
create or replace function alum.chapter_roster(p_chapter bigint, p_status text default 'active', p_limit int default 50, p_offset int default 0)
returns table (member_id bigint, full_name text, batch_year smallint, programme text, role text, status text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare c alum.chapter; v_admin boolean;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null then return; end if;
  v_admin := alum._chapter_admin(c.org_id, c.id) or alum.is_office(c.org_id);
  if not v_admin and not alum._chapter_active(c.org_id, c.id) then return; end if;
  if p_status <> 'active' and not v_admin then return; end if;
  return query
    select m.id, m.full_name, m.batch_year, m.programme, cm.role, cm.status, count(*) over ()
    from alum.chapter_member cm join alum.member m on m.org_id = cm.org_id and m.id = cm.member_id
    where cm.org_id = c.org_id and cm.chapter_id = c.id and cm.status = case when p_status in ('pending', 'left', 'removed') then p_status else 'active' end
      and (v_admin or m.show_in_directory or m.id = alum.my_member(c.org_id))
    order by cm.role desc, m.full_name
    limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ------------------------------------------------------------------ the wall
create or replace function alum.group_feed(p_chapter bigint, p_parent bigint default null, p_limit int default 30, p_before bigint default null)
returns table (id bigint, parent_id bigint, member_id bigint, author text, batch_year smallint, kind text, body text, pinned boolean,
               status text, hidden_reason text, created_at timestamptz, replies bigint, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c alum.chapter; v_admin boolean; v_me bigint;
begin
  select * into c from alum.chapter where chapter.id = p_chapter;
  if c.id is null then return; end if;
  v_admin := alum._chapter_admin(c.org_id, c.id) or alum.is_office(c.org_id);
  v_me := alum.my_member(c.org_id);
  if not v_admin and not alum._chapter_active(c.org_id, c.id) then return; end if;
  return query
    select p.id, p.parent_id, p.member_id, coalesce(m.full_name, 'Former member'), m.batch_year, p.kind, p.body, p.pinned, p.status, p.hidden_reason, p.created_at,
           (select count(*) from alum.group_post r where r.parent_id = p.id and r.status = 'visible'),
           (p.member_id is not null and p.member_id = v_me)
    from alum.group_post p left join alum.member m on m.org_id = p.org_id and m.id = p.member_id
    where p.org_id = c.org_id and p.chapter_id = c.id and p.parent_id is not distinct from p_parent
      and (p.status = 'visible' or v_admin or p.member_id = v_me)
      and p.status <> 'removed'
      and (p_before is null or p.id < p_before)
    order by (p.pinned and p_parent is null) desc, case when p_parent is null then p.id end desc, case when p_parent is not null then p.id end asc
    limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;

create or replace function alum.group_post_create(p_chapter bigint, p_body text, p_parent bigint default null, p_kind text default 'post') returns bigint
language plpgsql security definer set search_path = '' as $$
declare c alum.chapter; v_m bigint; v_id bigint; v_admin boolean; v_par alum.group_post;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null or c.status <> 'active' then raise exception 'That group is not open'; end if;
  v_m := alum.my_member(c.org_id);
  v_admin := alum._chapter_admin(c.org_id, c.id);
  if not v_admin and not alum._chapter_active(c.org_id, c.id) then raise exception 'Join the group to post'; end if;
  if p_kind not in ('post', 'announcement') then raise exception 'Unknown post type'; end if;
  if p_kind = 'announcement' and not v_admin then raise exception 'Only group admins can post announcements'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'Write something up to 2000 characters'; end if;
  if p_parent is not null then
    select * into v_par from alum.group_post where id = p_parent and chapter_id = c.id and parent_id is null and status = 'visible';
    if v_par.id is null then raise exception 'That post is not open for comments'; end if;
  end if;
  if v_m is not null and not v_admin and (
       (select count(*) from alum.group_post x where x.org_id = c.org_id and x.member_id = v_m and x.created_at > now() - interval '1 hour') >= 10
    or (select count(*) from alum.group_post x where x.org_id = c.org_id and x.member_id = v_m and x.created_at > now() - interval '1 day') >= 40) then
    raise exception 'You are posting too fast. Please try again later';
  end if;
  insert into alum.group_post (org_id, chapter_id, member_id, parent_id, kind, body, pinned)
  values (c.org_id, c.id, v_m, p_parent, p_kind, btrim(p_body), p_kind = 'announcement' and p_parent is null)
  returning id into v_id;
  return v_id;
end $$;

-- pin | unpin | hide | restore. Chapter admins, office, moderators.
create or replace function alum.group_post_action(p_post bigint, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.group_post;
begin
  select * into p from alum.group_post where id = p_post;
  if p.id is null then raise exception 'Post not found'; end if;
  if not (alum._chapter_admin(p.org_id, p.chapter_id) or alum.has_role(p.org_id, 'moderator')) then raise exception 'You cannot moderate this group'; end if;
  if p_action in ('pin', 'unpin') then
    if p.parent_id is not null then raise exception 'Only posts can be pinned'; end if;
    update alum.group_post set pinned = (p_action = 'pin') where id = p.id;
  elsif p_action = 'hide' then
    if char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Give a reason'; end if;
    update alum.group_post set status = 'hidden', hidden_reason = left(btrim(p_reason), 300), hidden_by = auth.uid(), pinned = false where id = p.id;
    update alum.group_report set status = 'actioned', handled_by = auth.uid(), handled_at = now() where post_id = p.id and status = 'open';
  elsif p_action = 'restore' then
    update alum.group_post set status = 'visible', hidden_reason = null, hidden_by = null where id = p.id;
    update alum.group_report set status = 'dismissed', handled_by = auth.uid(), handled_at = now() where post_id = p.id and status = 'open';
  else raise exception 'Unknown action';
  end if;
end $$;

create or replace function alum.group_post_delete_own(p_post bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.group_post;
begin
  select * into p from alum.group_post where id = p_post;
  if p.id is null or p.member_id is distinct from alum.my_member(p.org_id) then raise exception 'You can only remove your own posts'; end if;
  update alum.group_post set status = 'removed', pinned = false where id = p.id;
end $$;

create or replace function alum.group_post_report(p_post bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.group_post; v_m bigint; n int;
begin
  select * into p from alum.group_post where id = p_post;
  if p.id is null or p.status <> 'visible' then raise exception 'Post not found'; end if;
  v_m := alum.my_member(p.org_id);
  if v_m is null or not alum._chapter_active(p.org_id, p.chapter_id) then raise exception 'Only group members can report'; end if;
  if p.member_id = v_m then raise exception 'You cannot report your own post'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Tell us what is wrong'; end if;
  insert into alum.group_report (org_id, post_id, reporter_id, reason) values (p.org_id, p.id, v_m, left(btrim(p_reason), 300))
  on conflict (post_id, reporter_id) do nothing;
  select count(*) into n from alum.group_report where post_id = p.id and status = 'open';
  if n >= 3 then update alum.group_post set status = 'held', hidden_reason = 'Held for review after reports' where id = p.id and status = 'visible'; end if;
end $$;

-- ------------------------------------------------------------------ grants
do $g$
declare f text;
begin
  foreach f in array array[
    'alum.chapter_sync_me(uuid)', 'alum.chapter_sync_batches(uuid)', 'alum.chapter_overview(uuid)', 'alum.chapter_join(bigint)',
    'alum.chapter_leave(bigint)', 'alum.chapter_member_action(bigint,bigint,text)', 'alum.chapter_roster(bigint,text,int,int)',
    'alum.group_feed(bigint,bigint,int,bigint)', 'alum.group_post_create(bigint,text,bigint,text)', 'alum.group_post_action(bigint,text,text)',
    'alum.group_post_delete_own(bigint)', 'alum.group_post_report(bigint,text)',
    'alum._chapter_admin(uuid,bigint)', 'alum._chapter_active(uuid,bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $g$;

select alum.audit_attach(t) from unnest(array['alum.chapter', 'alum.chapter_member', 'alum.group_post', 'alum.group_report']::regclass[]) t;
do $w$
begin
  if to_regprocedure('alum.attach_write_guard(regclass)') is not null then
    perform alum.attach_write_guard(t) from unnest(array['alum.chapter', 'alum.chapter_member', 'alum.group_post', 'alum.group_report']::regclass[]) t;
  end if;
end $w$;

commit;
