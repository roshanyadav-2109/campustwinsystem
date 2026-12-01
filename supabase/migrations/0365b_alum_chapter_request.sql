-- Eternity Alumni, package C (1b/3): chapter_member holds ACTIVE members only.
--
-- Package B's directory privacy treats everyone in alum.chapter_member as a "chapter mate" (employer, contact fields
-- shared at chapter level). Requests that are still waiting, and people who left or were removed, must not count, so
-- they live in alum.chapter_request instead and chapter_member keeps only the people who really are in the group.
begin;

create table if not exists alum.chapter_request (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  chapter_id  bigint not null,
  member_id   bigint not null,
  status      text not null check (status in ('pending', 'left', 'removed')),
  at          timestamptz not null default now(),
  primary key (chapter_id, member_id),
  foreign key (org_id, chapter_id) references alum.chapter (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists chapter_request_open on alum.chapter_request (org_id, chapter_id, status);
alter table alum.chapter_request enable row level security;
drop policy if exists chapter_request_read on alum.chapter_request;
create policy chapter_request_read on alum.chapter_request for select to authenticated
  using (member_id = alum.my_member(org_id) or alum.is_office(org_id) or alum._chapter_admin(org_id, chapter_id));
grant select on alum.chapter_request to authenticated;
grant all on alum.chapter_request to service_role;

-- move anything that is not active out of chapter_member
insert into alum.chapter_request (org_id, chapter_id, member_id, status)
select org_id, chapter_id, member_id, status from alum.chapter_member where status <> 'active'
on conflict do nothing;
delete from alum.chapter_member where status <> 'active';
drop index if exists alum.chapter_member_member;
drop index if exists alum.chapter_member_chapter;
alter table alum.chapter_member drop column if exists status;
create index if not exists chapter_member_member on alum.chapter_member (org_id, member_id);
create index if not exists chapter_member_chapter on alum.chapter_member (org_id, chapter_id);

create or replace function alum._chapter_admin(p_org uuid, p_chapter bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    alum.has_role(p_org, 'office_admin')
    or exists (select 1 from alum.chapter c where c.org_id = p_org and c.id = p_chapter and alum.scope_ok(p_org, c.id, c.batch_year::int))
    or exists (select 1 from alum.chapter_member cm where cm.org_id = p_org and cm.chapter_id = p_chapter
               and cm.member_id = alum.my_member(p_org) and cm.role = 'admin'), false)
$$;

create or replace function alum._chapter_active(p_org uuid, p_chapter bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.chapter_member cm where cm.org_id = p_org and cm.chapter_id = p_chapter and cm.member_id = alum.my_member(p_org))
$$;

create or replace function alum.chapter_sync_me(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_year smallint; v_c bigint;
begin
  if v_m is null then return; end if;
  select m.batch_year into v_year from alum.member m where m.org_id = p_org and m.id = v_m and m.kind = 'alumnus';
  if v_year is null then return; end if;
  insert into alum.chapter (org_id, name, kind, batch_year, join_policy, auto_created, created_by)
  values (p_org, 'Batch of ' || v_year, 'batch', v_year, 'open', true, null)
  on conflict do nothing;
  select c.id into v_c from alum.chapter c where c.org_id = p_org and c.kind = 'batch' and c.batch_year = v_year and c.programme is null;
  if v_c is not null and not exists (select 1 from alum.chapter_request r where r.chapter_id = v_c and r.member_id = v_m and r.status in ('left', 'removed')) then
    insert into alum.chapter_member (org_id, chapter_id, member_id) values (p_org, v_c, v_m) on conflict do nothing;
  end if;
end $$;

create or replace function alum.chapter_sync_batches(p_org uuid) returns table (chapters_made int, members_added int)
language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only an office admin can do this'; end if;
  with ins as (
    insert into alum.chapter (org_id, name, kind, batch_year, join_policy, auto_created, created_by)
    select p_org, 'Batch of ' || y.batch_year, 'batch', y.batch_year, 'open', true, auth.uid()
    from (select distinct m.batch_year from alum.member m where m.org_id = p_org and m.status = 'verified' and m.kind = 'alumnus' and m.batch_year is not null) y
    on conflict do nothing returning 1)
  select count(*) into a from ins;
  with ins as (
    insert into alum.chapter_member (org_id, chapter_id, member_id)
    select p_org, c.id, m.id from alum.member m
    join alum.chapter c on c.org_id = m.org_id and c.kind = 'batch' and c.programme is null and c.batch_year = m.batch_year
    where m.org_id = p_org and m.status = 'verified' and m.kind = 'alumnus'
      and not exists (select 1 from alum.chapter_request r where r.chapter_id = c.id and r.member_id = m.id and r.status in ('left', 'removed'))
    on conflict do nothing returning 1)
  select count(*) into b from ins;
  return query select a, b;
end $$;

create or replace function alum.chapter_overview(p_org uuid)
returns table (id bigint, name text, kind text, description text, join_policy text, batch_year smallint, status text, members bigint, my_status text, my_role text)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select c.id, c.name, c.kind, c.description, c.join_policy, c.batch_year, c.status,
           (select count(*) from alum.chapter_member x where x.org_id = c.org_id and x.chapter_id = c.id),
           case when me.member_id is not null then 'active' else rq.status end, me.role
    from alum.chapter c
    left join alum.chapter_member me on me.chapter_id = c.id and me.member_id = v_m
    left join alum.chapter_request rq on rq.chapter_id = c.id and rq.member_id = v_m
    where c.org_id = p_org and (c.status = 'active' or alum.is_office(p_org))
    order by (me.member_id is not null) desc, c.kind, c.batch_year desc nulls last, c.name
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
  if exists (select 1 from alum.chapter_member where chapter_id = c.id and member_id = v_m) then return 'active'; end if;
  if exists (select 1 from alum.chapter_request where chapter_id = c.id and member_id = v_m and status = 'removed') then raise exception 'You cannot join this group'; end if;
  if c.join_policy = 'open' then
    delete from alum.chapter_request where chapter_id = c.id and member_id = v_m;
    insert into alum.chapter_member (org_id, chapter_id, member_id) values (c.org_id, c.id, v_m) on conflict do nothing;
    return 'active';
  end if;
  insert into alum.chapter_request (org_id, chapter_id, member_id, status) values (c.org_id, c.id, v_m, 'pending')
  on conflict (chapter_id, member_id) do update set status = 'pending', at = now();
  return 'pending';
end $$;

create or replace function alum.chapter_leave(p_chapter bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c alum.chapter; v_m bigint;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null then return; end if;
  v_m := alum.my_member(c.org_id);
  if v_m is null then return; end if;
  if exists (select 1 from alum.chapter_member where chapter_id = c.id and member_id = v_m) then
    delete from alum.chapter_member where chapter_id = c.id and member_id = v_m;
    insert into alum.chapter_request (org_id, chapter_id, member_id, status) values (c.org_id, c.id, v_m, 'left')
    on conflict (chapter_id, member_id) do update set status = 'left', at = now() where alum.chapter_request.status <> 'removed';
  else
    delete from alum.chapter_request where chapter_id = c.id and member_id = v_m and status = 'pending';
  end if;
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
  if p_action = 'approve' then
    if not exists (select 1 from alum.chapter_request where chapter_id = c.id and member_id = p_member and status = 'pending') then raise exception 'Nothing to approve'; end if;
    insert into alum.chapter_member (org_id, chapter_id, member_id) values (c.org_id, c.id, p_member) on conflict do nothing;
    delete from alum.chapter_request where chapter_id = c.id and member_id = p_member;
    perform alum.notify(c.org_id, p_member, 'chapter_approved', c.id::text);
  elsif p_action = 'reject' then
    update alum.chapter_request set status = 'removed', at = now() where chapter_id = c.id and member_id = p_member and status = 'pending';
    if not found then raise exception 'Nothing to reject'; end if;
  elsif p_action = 'remove' then
    delete from alum.chapter_member where chapter_id = c.id and member_id = p_member;
    if not found then raise exception 'That person is not in the group'; end if;
    insert into alum.chapter_request (org_id, chapter_id, member_id, status) values (c.org_id, c.id, p_member, 'removed')
    on conflict (chapter_id, member_id) do update set status = 'removed', at = now();
  elsif p_action in ('make_admin', 'make_member') then
    update alum.chapter_member set role = case p_action when 'make_admin' then 'admin' else 'member' end where chapter_id = c.id and member_id = p_member;
    if not found then raise exception 'That person is not in the group'; end if;
  else raise exception 'Unknown action';
  end if;
end $$;

drop function if exists alum.chapter_roster(bigint, text, int, int);
create or replace function alum.chapter_roster(p_chapter bigint, p_status text default 'active', p_limit int default 50, p_offset int default 0)
returns table (member_id bigint, full_name text, batch_year smallint, programme text, role text, status text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare c alum.chapter; v_admin boolean;
begin
  select * into c from alum.chapter where id = p_chapter;
  if c.id is null then return; end if;
  v_admin := alum._chapter_admin(c.org_id, c.id) or alum.is_office(c.org_id);
  if not v_admin and not alum._chapter_active(c.org_id, c.id) then return; end if;
  if p_status = 'pending' then
    if not v_admin then return; end if;
    return query
      select m.id, m.full_name, m.batch_year, m.programme, 'member'::text, r.status, count(*) over ()
      from alum.chapter_request r join alum.member m on m.org_id = r.org_id and m.id = r.member_id
      where r.org_id = c.org_id and r.chapter_id = c.id and r.status = 'pending'
      order by r.at limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
    return;
  end if;
  return query
    select m.id, m.full_name, m.batch_year, m.programme, cm.role, 'active'::text, count(*) over ()
    from alum.chapter_member cm join alum.member m on m.org_id = cm.org_id and m.id = cm.member_id
    where cm.org_id = c.org_id and cm.chapter_id = c.id
      and (v_admin or m.show_in_directory or m.id = alum.my_member(c.org_id))
    order by cm.role desc, m.full_name
    limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

revoke all on function alum.chapter_roster(bigint, text, int, int) from public, anon;
grant execute on function alum.chapter_roster(bigint, text, int, int) to authenticated, service_role;

select alum.audit_attach('alum.chapter_request');
do $w$
begin
  if to_regprocedure('alum.attach_write_guard(regclass)') is not null then perform alum.attach_write_guard('alum.chapter_request'::regclass); end if;
end $w$;

commit;
