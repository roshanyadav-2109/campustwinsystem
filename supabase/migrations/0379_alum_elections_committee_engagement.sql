-- 0379: Eternity Alumni, package E (4/5): association elections with a secret ballot, committee management, engagement score.
--
-- Elections: nominations, eligible voters ("all verified alumni" or "paid association members", plus chapter members for a chapter election),
-- one ballot per voter. SECRET BALLOT: who voted (alum.election_voted, date only) is kept apart from what was chosen (alum.election_ballot: random
-- id, no member, no time, no audit trigger, no read access for anyone). Results exist only after voting closes; the audit view shows turnout and
-- the list of voters, never choices. Ties at the cut-off are reported, never broken silently.
-- Committee: office-bearer roster per association or chapter with terms (filled from a closed election), minutes and resolutions, a public page.
-- Engagement score: events attended, mentoring, donations, jobs posted, profile completeness; weights are settings; a leaderboard is opt-in per
-- person (consent purpose 'leaderboard') and per organisation; the summary is a plain set of counts for accreditation notes.
-- Also: the moderation queue now lists held group posts. Idempotent. Needs 0370 to 0372.
begin;

create temp table _e_before on commit drop as select oid from pg_proc where pronamespace = 'alum'::regnamespace;

-- ------------------------------------------------------------------ committee
create table if not exists alum.committee (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  chapter_id  bigint references alum.chapter(id) on delete set null,
  description text check (description is null or char_length(description) <= 1000),
  is_public   boolean not null default false,
  slug        text unique check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  created_at  timestamptz not null default now(),
  unique (org_id, name)
);
create table if not exists alum.committee_member (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  committee_id bigint not null references alum.committee(id) on delete cascade,
  member_id   bigint references alum.member(id) on delete set null,
  person_name text check (person_name is null or char_length(btrim(person_name)) between 1 and 150),
  role        text not null default 'member' check (role in ('president', 'vice_president', 'secretary', 'joint_secretary', 'treasurer', 'member', 'patron', 'other')),
  role_title  text check (role_title is null or char_length(role_title) <= 80),
  term_start  date not null default current_date,
  term_end    date,
  election_id bigint,
  show_public boolean not null default true,
  created_at  timestamptz not null default now(),
  check (member_id is not null or person_name is not null),
  check (term_end is null or term_end >= term_start)
);
create index if not exists alum_committee_member_c on alum.committee_member (committee_id, term_start);
create table if not exists alum.committee_meeting (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  committee_id  bigint not null references alum.committee(id) on delete cascade,
  kind          text not null default 'meeting' check (kind in ('meeting', 'agm', 'resolution')),
  held_on       date not null,
  title         text not null check (char_length(btrim(title)) between 1 and 160),
  resolution_no text check (resolution_no is null or char_length(resolution_no) <= 40),
  minutes       text check (minutes is null or char_length(minutes) <= 20000),
  file_key      text check (file_key is null or file_key ~ '^alumni/[0-9a-f-]{36}/committee/[0-9]+/[A-Za-z0-9._-]{1,120}$'),
  file_name     text check (file_name is null or char_length(file_name) <= 120),
  is_public     boolean not null default false,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists alum_committee_meeting_c on alum.committee_meeting (committee_id, held_on desc);

create or replace function alum._committee_admin(p_org uuid, p_committee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select alum.has_role(p_org, 'office_admin') or exists (select 1 from alum.committee c where c.org_id = p_org and c.id = p_committee and c.chapter_id is not null and alum.scope_ok(p_org, c.chapter_id, null))
$$;
create or replace function alum._committee_current(p_org uuid, p_committee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.committee_member x where x.committee_id = p_committee and x.org_id = p_org and x.member_id = alum.my_member(p_org)
                    and x.term_start <= current_date and (x.term_end is null or x.term_end >= current_date))
$$;
grant execute on function alum._committee_current(uuid, bigint) to authenticated;

alter table alum.committee enable row level security; alter table alum.committee_member enable row level security; alter table alum.committee_meeting enable row level security;
drop policy if exists committee_read on alum.committee; create policy committee_read on alum.committee for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists committee_member_read on alum.committee_member; create policy committee_member_read on alum.committee_member for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists committee_meeting_read on alum.committee_meeting;
create policy committee_meeting_read on alum.committee_meeting for select to authenticated using (alum.is_office(org_id) or (alum.role(org_id) is not null and is_public) or alum._committee_current(org_id, committee_id));
revoke all on alum.committee, alum.committee_member, alum.committee_meeting from public, anon, authenticated;
grant select on alum.committee, alum.committee_member, alum.committee_meeting to authenticated;
grant all on alum.committee, alum.committee_member, alum.committee_meeting to service_role;

create or replace function alum.committee_save(p_org uuid, p_id bigint, p_name text, p_chapter bigint, p_desc text, p_public boolean, p_slug text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_slug text := nullif(lower(btrim(coalesce(p_slug, ''))), '');
begin
  if p_chapter is not null then
    if not alum.scope_ok(p_org, p_chapter, null) then raise exception 'You cannot manage this chapter'; end if;
  elsif not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can manage the association committee'; end if;
  if coalesce(p_public, false) and v_slug is null then raise exception 'A public committee page needs an address (letters, numbers and dashes)'; end if;
  if p_id is null then
    insert into alum.committee (org_id, name, chapter_id, description, is_public, slug) values (p_org, btrim(p_name), p_chapter, nullif(btrim(p_desc), ''), coalesce(p_public, false), v_slug) returning id into v_id;
  else
    update alum.committee set name = btrim(p_name), description = nullif(btrim(p_desc), ''), is_public = coalesce(p_public, false), slug = v_slug
     where org_id = p_org and id = p_id and alum._committee_admin(p_org, id) returning id into v_id;
    if v_id is null then raise exception 'Committee not found'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'That committee name or page address is already used';
end $$;

create or replace function alum.committee_member_save(p_org uuid, p_committee bigint, p_id bigint, p_member bigint, p_name text, p_role text, p_title text, p_start date, p_end date, p_show boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not alum._committee_admin(p_org, p_committee) then raise exception 'You cannot manage this committee'; end if;
  if not exists (select 1 from alum.committee where org_id = p_org and id = p_committee) then raise exception 'Committee not found'; end if;
  if p_member is not null and not exists (select 1 from alum.member m where m.org_id = p_org and m.id = p_member and m.status = 'verified') then raise exception 'Choose a verified alumnus'; end if;
  if p_id is null then
    insert into alum.committee_member (org_id, committee_id, member_id, person_name, role, role_title, term_start, term_end, show_public)
    values (p_org, p_committee, p_member, nullif(btrim(p_name), ''), p_role, nullif(btrim(p_title), ''), coalesce(p_start, current_date), p_end, coalesce(p_show, true)) returning id into v_id;
  else
    update alum.committee_member set member_id = p_member, person_name = nullif(btrim(p_name), ''), role = p_role, role_title = nullif(btrim(p_title), ''),
           term_start = coalesce(p_start, term_start), term_end = p_end, show_public = coalesce(p_show, show_public)
     where org_id = p_org and committee_id = p_committee and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Office-bearer not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function alum.committee_member_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c bigint;
begin
  select committee_id into v_c from alum.committee_member where org_id = p_org and id = p_id;
  if v_c is null or not alum._committee_admin(p_org, v_c) then raise exception 'Not found'; end if;
  delete from alum.committee_member where id = p_id;
end $$;

create or replace function alum.committee_meeting_save(p_org uuid, p_committee bigint, p_id bigint, p_kind text, p_held date, p_title text, p_resno text, p_minutes text, p_file_key text, p_file_name text, p_public boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_old text;
begin
  if not alum._committee_admin(p_org, p_committee) then raise exception 'You cannot manage this committee'; end if;
  if nullif(p_file_key, '') is not null and p_file_key not like 'alumni/' || p_org::text || '/committee/%' then raise exception 'That file does not belong to this organisation'; end if;
  if p_id is null then
    insert into alum.committee_meeting (org_id, committee_id, kind, held_on, title, resolution_no, minutes, file_key, file_name, is_public)
    values (p_org, p_committee, coalesce(p_kind, 'meeting'), p_held, btrim(p_title), nullif(btrim(p_resno), ''), nullif(btrim(p_minutes), ''), nullif(p_file_key, ''), left(nullif(p_file_name, ''), 120), coalesce(p_public, false)) returning id into v_id;
  else
    select file_key into v_old from alum.committee_meeting where org_id = p_org and committee_id = p_committee and id = p_id;
    update alum.committee_meeting set kind = coalesce(p_kind, kind), held_on = p_held, title = btrim(p_title), resolution_no = nullif(btrim(p_resno), ''), minutes = nullif(btrim(p_minutes), ''),
           file_key = coalesce(nullif(p_file_key, ''), file_key), file_name = coalesce(left(nullif(p_file_name, ''), 120), file_name), is_public = coalesce(p_public, is_public)
     where org_id = p_org and committee_id = p_committee and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Record not found'; end if;
    if v_old is not null and nullif(p_file_key, '') is not null and v_old <> p_file_key then perform alum.queue_file_delete(p_org, v_old, null); end if;
  end if;
  return v_id;
end $$;
create or replace function alum.committee_meeting_delete(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m alum.committee_meeting;
begin
  select * into m from alum.committee_meeting where org_id = p_org and id = p_id;
  if m.id is null or not alum._committee_admin(p_org, m.committee_id) then raise exception 'Not found'; end if;
  delete from alum.committee_meeting where id = p_id;
  if m.file_key is not null then perform alum.queue_file_delete(p_org, m.file_key, null); end if;
end $$;
-- the stored file of a minutes record, for the checked download route (logged)
create or replace function alum.committee_file(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare m alum.committee_meeting;
begin
  select * into m from alum.committee_meeting x where x.org_id = p_org and x.id = p_id;
  if m.id is null or m.file_key is null then return null; end if;
  if not (alum.is_office(p_org) or (alum.role(p_org) is not null and m.is_public) or alum._committee_current(p_org, m.committee_id)) then return null; end if;
  perform alum.log_access(p_org, 'download', 'committee_file:' || m.id, left(m.title, 120));
  return m.file_key;
end $$;

-- "Our committee": no sign-in; only a committee the office switched to public, only current office-bearers who agreed to be shown, only public records.
create or replace function alum.committee_public(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c alum.committee; v_inst text;
begin
  select * into c from alum.committee x where x.slug = lower(btrim(coalesce(p_slug, ''))) and x.is_public;
  if c.id is null or not alum.subscribed(c.org_id) then return null; end if;
  select coalesce(s.display_name, o.name) into v_inst from core.organisation o left join alum.settings s on s.org_id = o.id where o.id = c.org_id;
  return jsonb_build_object('name', c.name, 'institution', v_inst, 'description', c.description,
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(m.full_name, x.person_name), 'batch_year', m.batch_year, 'role', x.role, 'role_title', x.role_title, 'term_start', x.term_start, 'term_end', x.term_end)
                          order by case x.role when 'president' then 1 when 'vice_president' then 2 when 'secretary' then 3 when 'joint_secretary' then 4 when 'treasurer' then 5 when 'patron' then 6 else 7 end, coalesce(m.full_name, x.person_name))
                          from alum.committee_member x left join alum.member m on m.id = x.member_id and m.erased_at is null
                         where x.committee_id = c.id and x.show_public and x.term_start <= current_date and (x.term_end is null or x.term_end >= current_date)), '[]'),
    'records', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'held_on', r.held_on, 'title', r.title, 'resolution_no', r.resolution_no, 'minutes', r.minutes) order by r.held_on desc)
                           from (select * from alum.committee_meeting y where y.committee_id = c.id and y.is_public order by y.held_on desc limit 30) r), '[]'));
end $$;

-- ------------------------------------------------------------------ elections
create table if not exists alum.election (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 160),
  description  text check (description is null or char_length(description) <= 2000),
  body         text not null default 'association' check (body in ('association', 'chapter')),
  chapter_id   bigint references alum.chapter(id) on delete set null,
  electorate   text not null default 'all_verified' check (electorate in ('all_verified', 'paid_members')),
  nom_opens    timestamptz not null,
  nom_closes   timestamptz not null,
  vote_opens   timestamptz not null,
  vote_closes  timestamptz not null,
  status       text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
  finalised_at timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  check (nom_opens < nom_closes and nom_closes <= vote_opens and vote_opens < vote_closes),
  check (body <> 'chapter' or chapter_id is not null)
);
create table if not exists alum.election_post (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  election_id bigint not null references alum.election(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  seats       integer not null default 1 check (seats between 1 and 20),
  pos         integer not null default 0
);
create index if not exists alum_election_post_e on alum.election_post (election_id, pos);
create table if not exists alum.election_nomination (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  election_id  bigint not null references alum.election(id) on delete cascade,
  post_id      bigint not null references alum.election_post(id) on delete cascade,
  member_id    bigint not null references alum.member(id) on delete cascade,
  nominated_by bigint references alum.member(id) on delete set null,
  statement    text check (statement is null or char_length(statement) <= 800),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  reason       text check (reason is null or char_length(reason) <= 300),
  created_at   timestamptz not null default now(),
  unique (post_id, member_id)
);
-- who voted (date only, never the choice)
create table if not exists alum.election_voted (
  election_id bigint not null references alum.election(id) on delete cascade,
  member_id   bigint not null references alum.member(id) on delete cascade,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  voted_on    date not null default current_date,
  primary key (election_id, member_id)
);
-- what was chosen (nothing here identifies the voter: random id, no member, no time; null nomination = abstain)
create table if not exists alum.election_ballot (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  election_id   bigint not null references alum.election(id) on delete cascade,
  post_id       bigint not null references alum.election_post(id) on delete cascade,
  nomination_id bigint references alum.election_nomination(id) on delete cascade
);
create index if not exists alum_election_ballot_e on alum.election_ballot (election_id, post_id);
alter table alum.election enable row level security; alter table alum.election_post enable row level security; alter table alum.election_nomination enable row level security;
alter table alum.election_voted enable row level security; alter table alum.election_ballot enable row level security;
drop policy if exists election_read on alum.election; create policy election_read on alum.election for select to authenticated using (alum.is_office(org_id) or (status <> 'draft' and alum.role(org_id) is not null));
drop policy if exists election_post_read on alum.election_post; create policy election_post_read on alum.election_post for select to authenticated using (alum.is_office(org_id) or alum.role(org_id) is not null);
drop policy if exists election_nom_read on alum.election_nomination;
create policy election_nom_read on alum.election_nomination for select to authenticated using (alum.is_office(org_id) or member_id = alum.my_member(org_id) or (status = 'accepted' and alum.role(org_id) is not null));
drop policy if exists election_voted_read on alum.election_voted; create policy election_voted_read on alum.election_voted for select to authenticated using (member_id = alum.my_member(org_id));
revoke all on alum.election, alum.election_post, alum.election_nomination, alum.election_voted, alum.election_ballot from public, anon, authenticated;
grant select on alum.election, alum.election_post, alum.election_nomination, alum.election_voted to authenticated;
grant all on alum.election, alum.election_post, alum.election_nomination, alum.election_voted, alum.election_ballot to service_role;
-- the audit trail must never see ballots (it would record the signed-in voter beside the choice)
drop trigger if exists audit_change on alum.election_ballot;

create or replace function alum._election_phase(e alum.election) returns text
language sql stable set search_path = '' as $$
  select case when e.status <> 'published' then e.status when now() < e.nom_opens then 'upcoming' when now() < e.nom_closes then 'nominations'
              when now() < e.vote_opens then 'between' when now() < e.vote_closes then 'voting' else 'closed' end
$$;

-- May this alumnus vote or stand? Verified alumnus; paid-members elections need current association membership; chapter elections need the chapter.
create or replace function alum._election_eligible(e alum.election, p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.member m where m.id = p_member and m.org_id = e.org_id and m.status = 'verified' and m.kind = 'alumnus' and m.merged_into is null and m.erased_at is null)
     and (e.electorate = 'all_verified' or exists (select 1 from alum.membership ms where ms.member_id = p_member and ms.org_id = e.org_id and ms.status = 'active' and ms.starts_on <= current_date and (ms.ends_on is null or ms.ends_on >= current_date) and not coalesce(ms.is_test, false)))
     and (e.body <> 'chapter' or exists (select 1 from alum.chapter_member c where c.chapter_id = e.chapter_id and c.member_id = p_member))
$$;

create or replace function alum._election_admin(p_org uuid, p_body text, p_chapter bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_body = 'chapter' then alum.scope_ok(p_org, p_chapter, null) else alum.has_role(p_org, 'office_admin') end
$$;

create or replace function alum.election_save(p_org uuid, p_id bigint, p_title text, p_desc text, p_body text, p_chapter bigint, p_electorate text,
                                              p_nom_opens timestamptz, p_nom_closes timestamptz, p_vote_opens timestamptz, p_vote_closes timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; e alum.election;
begin
  if not alum._election_admin(p_org, coalesce(p_body, 'association'), p_chapter) then raise exception 'You cannot run this election'; end if;
  if p_id is null then
    insert into alum.election (org_id, title, description, body, chapter_id, electorate, nom_opens, nom_closes, vote_opens, vote_closes)
    values (p_org, btrim(p_title), nullif(btrim(p_desc), ''), coalesce(p_body, 'association'), case when p_body = 'chapter' then p_chapter end, coalesce(p_electorate, 'all_verified'), p_nom_opens, p_nom_closes, p_vote_opens, p_vote_closes) returning id into v_id;
  else
    select * into e from alum.election where org_id = p_org and id = p_id for update;
    if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) then raise exception 'Election not found'; end if;
    if e.status <> 'draft' then raise exception 'Only a draft election can be edited'; end if;
    update alum.election set title = btrim(p_title), description = nullif(btrim(p_desc), ''), electorate = coalesce(p_electorate, electorate),
           nom_opens = p_nom_opens, nom_closes = p_nom_closes, vote_opens = p_vote_opens, vote_closes = p_vote_closes where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
exception when check_violation then raise exception 'Check the dates: nominations open, nominations close, voting opens, voting closes, in that order';
end $$;

create or replace function alum.election_post_save(p_org uuid, p_election bigint, p_id bigint, p_title text, p_seats integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_id bigint;
begin
  select * into e from alum.election where org_id = p_org and id = p_election;
  if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) then raise exception 'Election not found'; end if;
  if e.status <> 'draft' then raise exception 'Posts can only change while the election is a draft'; end if;
  if p_id is null then
    insert into alum.election_post (org_id, election_id, title, seats, pos) values (p_org, p_election, btrim(p_title), coalesce(p_seats, 1), (select coalesce(max(pos), 0) + 1 from alum.election_post where election_id = p_election)) returning id into v_id;
  else
    update alum.election_post set title = btrim(p_title), seats = coalesce(p_seats, seats) where org_id = p_org and election_id = p_election and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Post not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function alum.election_post_delete(p_org uuid, p_election bigint, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare e alum.election;
begin
  select * into e from alum.election where org_id = p_org and id = p_election;
  if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) or e.status <> 'draft' then raise exception 'Election not found or no longer a draft'; end if;
  delete from alum.election_post where org_id = p_org and election_id = p_election and id = p_id;
end $$;

create or replace function alum.election_publish(p_org uuid, p_id bigint, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e alum.election;
begin
  select * into e from alum.election where org_id = p_org and id = p_id for update;
  if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) then raise exception 'Election not found'; end if;
  if coalesce(p_cancel, false) then
    if e.status = 'cancelled' or alum._election_phase(e) = 'closed' then raise exception 'This election has already ended'; end if;
    update alum.election set status = 'cancelled' where id = p_id; return;
  end if;
  if e.status <> 'draft' then raise exception 'Already published'; end if;
  if not exists (select 1 from alum.election_post where election_id = p_id) then raise exception 'Add at least one post to elect'; end if;
  if e.vote_closes <= now() then raise exception 'The voting dates are already past'; end if;
  update alum.election set status = 'published' where id = p_id;
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select p_org, m.id, 'election', p_id::text, left('Election: ' || e.title, 200) from alum.member m
   where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and alum._election_eligible(e, m.id)
  on conflict (member_id, kind, ref) where read_at is null do nothing;
end $$;

-- A candidate stands for a post (self), or the office adds one (accepted at once).
create or replace function alum.election_nominate(p_org uuid, p_election bigint, p_post bigint, p_member bigint default null, p_statement text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_me bigint := alum._me(p_org); v_target bigint; v_id bigint; v_office boolean;
begin
  select * into e from alum.election where org_id = p_org and id = p_election and status = 'published';
  if e.id is null then raise exception 'Election not found'; end if;
  if not exists (select 1 from alum.election_post where id = p_post and election_id = p_election) then raise exception 'Post not found'; end if;
  v_office := p_member is not null and alum._election_admin(p_org, e.body, e.chapter_id);
  if p_member is not null and p_member is distinct from v_me and not v_office then raise exception 'You can only nominate yourself; the office can add others'; end if;
  v_target := coalesce(p_member, v_me);
  if v_target is null then raise exception 'Only a verified alumnus can stand'; end if;
  if not v_office and alum._election_phase(e) <> 'nominations' then raise exception 'Nominations are not open'; end if;
  if v_office and alum._election_phase(e) not in ('upcoming', 'nominations', 'between') then raise exception 'Voting has started; nominations are closed'; end if;
  if not alum._election_eligible(e, v_target) then raise exception 'This person is not eligible to stand'; end if;
  insert into alum.election_nomination (org_id, election_id, post_id, member_id, nominated_by, statement, status)
  values (p_org, p_election, p_post, v_target, coalesce(v_me, p_member), left(nullif(btrim(p_statement), ''), 800), case when v_office then 'accepted' else 'pending' end) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'Already nominated for this post';
end $$;

create or replace function alum.election_nomination_decide(p_org uuid, p_id bigint, p_accept boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare n alum.election_nomination; e alum.election;
begin
  select * into n from alum.election_nomination where org_id = p_org and id = p_id for update;
  if n.id is null then raise exception 'Nomination not found'; end if;
  select * into e from alum.election where id = n.election_id;
  if not alum._election_admin(p_org, e.body, e.chapter_id) then raise exception 'You cannot decide nominations'; end if;
  if alum._election_phase(e) not in ('upcoming', 'nominations', 'between') then raise exception 'Voting has started; nominations are closed'; end if;
  if not coalesce(p_accept, false) and nullif(btrim(p_reason), '') is null then raise exception 'Give a reason when refusing'; end if;
  update alum.election_nomination set status = case when coalesce(p_accept, false) then 'accepted' else 'rejected' end, reason = left(nullif(btrim(p_reason), ''), 300) where id = p_id;
  perform alum.notify(p_org, n.member_id, 'election_nomination', p_id::text);
end $$;

create or replace function alum.election_withdraw(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare n alum.election_nomination; e alum.election;
begin
  select * into n from alum.election_nomination where org_id = p_org and id = p_id and member_id = alum.my_member(p_org);
  if n.id is null then raise exception 'Nomination not found'; end if;
  select * into e from alum.election where id = n.election_id;
  if alum._election_phase(e) not in ('nominations', 'between', 'upcoming') then raise exception 'Voting has started; you can no longer withdraw'; end if;
  update alum.election_nomination set status = 'withdrawn' where id = p_id;
end $$;

create or replace function alum.election_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if alum.role(p_org) is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'body', e.body, 'electorate', e.electorate, 'status', e.status, 'phase', alum._election_phase(e),
      'nom_opens', e.nom_opens, 'nom_closes', e.nom_closes, 'vote_opens', e.vote_opens, 'vote_closes', e.vote_closes, 'finalised', e.finalised_at is not null,
      'eligible', v_me is not null and alum._election_eligible(e, v_me), 'voted', v_me is not null and exists (select 1 from alum.election_voted v where v.election_id = e.id and v.member_id = v_me)) order by e.vote_closes desc)
    from alum.election e where e.org_id = p_org and (e.status <> 'draft' or alum.is_office(p_org))), '[]'::jsonb);
end $$;

create or replace function alum.election_get(p_org uuid, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e alum.election; v_me bigint := alum.my_member(p_org); v_off boolean;
begin
  select * into e from alum.election where org_id = p_org and id = p_id;
  if e.id is null or alum.role(p_org) is null or (e.status = 'draft' and not alum.is_office(p_org)) then return null; end if;
  v_off := alum.is_office(p_org);
  return jsonb_build_object('id', e.id, 'title', e.title, 'description', e.description, 'body', e.body, 'chapter_id', e.chapter_id, 'electorate', e.electorate, 'status', e.status, 'phase', alum._election_phase(e),
    'nom_opens', e.nom_opens, 'nom_closes', e.nom_closes, 'vote_opens', e.vote_opens, 'vote_closes', e.vote_closes, 'finalised', e.finalised_at is not null,
    'can_manage', alum._election_admin(p_org, e.body, e.chapter_id),
    'eligible', v_me is not null and alum._election_eligible(e, v_me), 'voted', v_me is not null and exists (select 1 from alum.election_voted v where v.election_id = e.id and v.member_id = v_me),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'seats', p.seats,
        'candidates', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'member_id', n.member_id, 'name', m.full_name, 'batch_year', m.batch_year, 'statement', n.statement, 'status', n.status, 'reason', n.reason,
                                  'mine', n.member_id = v_me) order by m.full_name)
                                  from alum.election_nomination n join alum.member m on m.id = n.member_id
                                 where n.post_id = p.id and (n.status = 'accepted' or v_off or n.member_id = v_me)), '[]')) order by p.pos, p.id)
        from alum.election_post p where p.election_id = e.id), '[]'));
end $$;

-- One ballot per voter: every post answered (a nomination id, a list for several seats, or null to abstain).
create or replace function alum.election_vote(p_org uuid, p_id bigint, p_choices jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_me bigint := alum._me(p_org); p record; v jsonb; v_ids bigint[]; x bigint; v_q text := current_setting('alum.quiet', true);
begin
  if v_me is null then raise exception 'Only a verified alumnus can vote'; end if;
  select * into e from alum.election where org_id = p_org and id = p_id and status = 'published';
  if e.id is null then raise exception 'Election not found'; end if;
  if alum._election_phase(e) <> 'voting' then raise exception 'Voting is not open'; end if;
  if not alum._election_eligible(e, v_me) then raise exception 'You are not on the voters'' list for this election'; end if;
  if p_choices is null or jsonb_typeof(p_choices) <> 'object' then raise exception 'Send your choices'; end if;
  perform set_config('alum.quiet', 'on', true);
  begin
    insert into alum.election_voted (election_id, member_id, org_id) values (p_id, v_me, p_org);
  exception when unique_violation then raise exception 'You have already voted in this election'; end;
  for p in select * from alum.election_post where election_id = p_id order by pos, id loop
    if not (p_choices ? p.id::text) then raise exception 'Choose for every post (or abstain): %', p.title; end if;
    v := p_choices -> p.id::text;
    v_ids := case when jsonb_typeof(v) = 'null' then '{}'::bigint[]
                  when jsonb_typeof(v) = 'number' then array[(v #>> '{}')::bigint]
                  when jsonb_typeof(v) = 'array' then (select coalesce(array_agg(distinct (e2 #>> '{}')::bigint), '{}') from jsonb_array_elements(v) e2)
                  else null end;
    if v_ids is null then raise exception 'Choices are not valid for: %', p.title; end if;
    if cardinality(v_ids) > p.seats then raise exception 'At most % choice(s) for: %', p.seats, p.title; end if;
    if cardinality(v_ids) = 0 then
      insert into alum.election_ballot (org_id, election_id, post_id, nomination_id) values (p_org, p_id, p.id, null);
    else
      foreach x in array v_ids loop
        if not exists (select 1 from alum.election_nomination n where n.id = x and n.post_id = p.id and n.status = 'accepted') then raise exception 'That candidate is not standing for: %', p.title; end if;
        insert into alum.election_ballot (org_id, election_id, post_id, nomination_id) values (p_org, p_id, p.id, x);
      end loop;
    end if;
  end loop;
  perform set_config('alum.quiet', coalesce(v_q, ''), true);
  perform alum._log(p_org, 'change', 'voted', 'election', p_id::text, left(e.title, 160), null, null, null, null);   -- the fact of voting, never the choice
end $$;

-- Votes per candidate with winners and ties (only readable once voting has closed; used by results and finalise).
create or replace function alum._election_tally(p_election bigint) returns table (post_id bigint, nomination_id bigint, member_id bigint, votes bigint, rn integer, elected boolean, tied boolean)
language sql stable security definer set search_path = '' as $$
  with c as (
    select n.post_id, n.id nomination_id, n.member_id, p.seats, count(b.id) votes,
           row_number() over (partition by n.post_id order by count(b.id) desc, n.id) rn, count(*) over (partition by n.post_id) nominees
      from alum.election_nomination n join alum.election_post p on p.id = n.post_id
      left join alum.election_ballot b on b.nomination_id = n.id
     where n.election_id = p_election and n.status = 'accepted' group by n.post_id, n.id, n.member_id, p.seats),
  k as (select c.*, max(case when c.rn = c.seats then c.votes end) over (partition by c.post_id) as cut_votes, max(case when c.rn = c.seats + 1 then c.votes end) over (partition by c.post_id) as next_votes from c)
  select k.post_id, k.nomination_id, k.member_id, k.votes, k.rn::int,
         (k.rn <= k.seats and (k.nominees <= k.seats or (k.votes > 0 and (k.next_votes is null or k.votes > k.next_votes)))) as elected,
         (k.nominees > k.seats and k.next_votes is not null and k.cut_votes = k.next_votes and k.votes = k.cut_votes) as tied
    from k
$$;

create or replace function alum.election_results(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_eligible int; v_voted int;
begin
  select * into e from alum.election where org_id = p_org and id = p_id;
  if e.id is null or alum.role(p_org) is null then return null; end if;
  if alum._election_phase(e) <> 'closed' then raise exception 'Results are shown after voting closes'; end if;
  select count(*) into v_voted from alum.election_voted where election_id = p_id;
  select count(*) into v_eligible from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and alum._election_eligible(e, m.id);
  return jsonb_build_object('title', e.title, 'finalised', e.finalised_at is not null, 'voted', v_voted, 'eligible', v_eligible,
    'turnout_pct', case when v_eligible > 0 then round(100.0 * v_voted / v_eligible, 1) end,
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'seats', p.seats,
        'abstained', (select count(*) from alum.election_ballot b where b.post_id = p.id and b.nomination_id is null),
        'tie', exists (select 1 from alum._election_tally(p_id) t where t.post_id = p.id and t.tied),
        'candidates', coalesce((select jsonb_agg(jsonb_build_object('nomination_id', t.nomination_id, 'name', m.full_name, 'votes', t.votes, 'elected', t.elected, 'tied', t.tied) order by t.votes desc, m.full_name)
                                  from alum._election_tally(p_id) t join alum.member m on m.id = t.member_id where t.post_id = p.id), '[]')) order by p.pos, p.id)
        from alum.election_post p where p.election_id = p_id), '[]'));
end $$;

-- Audit without secrets: turnout, a ballot count that must equal the voter count, and who voted (after close). Never choices.
create or replace function alum.election_audit(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_voted int; v_posts int; v_ballot_voters int;
begin
  select * into e from alum.election where org_id = p_org and id = p_id;
  if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) and not alum.has_role(p_org, 'viewer') then raise exception 'Election not found'; end if;
  select count(*) into v_voted from alum.election_voted where election_id = p_id;
  select count(*) into v_posts from alum.election_post where election_id = p_id;
  select count(*) into v_ballot_voters from (select 1 from alum.election_ballot where election_id = p_id group by post_id having count(*) > 0 limit 1) z;
  return jsonb_build_object('phase', alum._election_phase(e), 'voted', v_voted,
    'ballots_consistent', not exists (select 1 from alum.election_post p where p.election_id = p_id
        and (select count(distinct b.id) filter (where true) from alum.election_ballot b where b.post_id = p.id) < v_voted),
    'voters', case when alum._election_phase(e) = 'closed' then coalesce((select jsonb_agg(jsonb_build_object('name', m.full_name, 'batch_year', m.batch_year, 'voted_on', v.voted_on) order by m.full_name)
                                      from alum.election_voted v join alum.member m on m.id = v.member_id where v.election_id = p_id), '[]') end);
end $$;

-- After close: winners become office-bearers of the association (or chapter) committee; ties are listed for the office to settle by hand.
create or replace function alum.election_finalise(p_org uuid, p_id bigint, p_term_years integer default 2) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e alum.election; v_c bigint; v_name text; t record; v_added int := 0; v_ties jsonb := '[]'::jsonb; v_role text; v_title text;
begin
  select * into e from alum.election where org_id = p_org and id = p_id for update;
  if e.id is null or not alum._election_admin(p_org, e.body, e.chapter_id) then raise exception 'Election not found'; end if;
  if alum._election_phase(e) <> 'closed' then raise exception 'Voting has not closed yet'; end if;
  if e.finalised_at is not null then raise exception 'Already finalised'; end if;
  if coalesce(p_term_years, 2) not between 1 and 10 then raise exception 'A term is 1 to 10 years'; end if;
  if e.body = 'chapter' then
    select id into v_c from alum.committee where org_id = p_org and chapter_id = e.chapter_id order by id limit 1;
    if v_c is null then
      select name || ' committee' into v_name from alum.chapter where id = e.chapter_id;
      insert into alum.committee (org_id, name, chapter_id) values (p_org, left(coalesce(v_name, 'Chapter committee'), 120), e.chapter_id) returning id into v_c;
    end if;
  else
    select id into v_c from alum.committee where org_id = p_org and chapter_id is null and name = 'Alumni Association Committee';
    if v_c is null then insert into alum.committee (org_id, name) values (p_org, 'Alumni Association Committee') returning id into v_c; end if;
  end if;
  for t in select y.*, p.title as post_title from alum._election_tally(p_id) y join alum.election_post p on p.id = y.post_id where y.elected order by y.post_id, y.rn loop
    v_title := t.post_title;
    v_role := case when v_title ilike '%vice%president%' then 'vice_president' when v_title ilike '%joint%secretary%' then 'joint_secretary' when v_title ilike '%president%' then 'president'
                   when v_title ilike '%secretary%' then 'secretary' when v_title ilike '%treasurer%' then 'treasurer' else 'member' end;
    -- earlier holders of the same post stop the day before
    update alum.committee_member set term_end = current_date - 1
     where committee_id = v_c and role = v_role and role_title is not distinct from v_title and (term_end is null or term_end >= current_date) and term_start < current_date;
    insert into alum.committee_member (org_id, committee_id, member_id, role, role_title, term_start, term_end, election_id)
    values (p_org, v_c, t.member_id, v_role, v_title, current_date, (current_date + make_interval(years => coalesce(p_term_years, 2)))::date - 1, p_id);
    v_added := v_added + 1;
  end loop;
  select coalesce(jsonb_agg(distinct p.title), '[]') into v_ties from alum._election_tally(p_id) y join alum.election_post p on p.id = y.post_id where y.tied;
  update alum.election set finalised_at = now() where id = p_id;
  return jsonb_build_object('committee_id', v_c, 'added', v_added, 'tied_posts', v_ties);
end $$;

-- ------------------------------------------------------------------ engagement score
create table if not exists alum.engagement_setting (
  org_id         uuid primary key references core.organisation(id) on delete cascade,
  w_event        integer not null default 5 check (w_event between 0 and 100),
  w_mentor       integer not null default 10 check (w_mentor between 0 and 100),
  w_donation     integer not null default 10 check (w_donation between 0 and 100),
  w_job          integer not null default 5 check (w_job between 0 and 100),
  w_profile      integer not null default 20 check (w_profile between 0 and 100),
  window_months  integer not null default 12 check (window_months between 1 and 60),
  leaderboard_on boolean not null default false,
  updated_at     timestamptz not null default now()
);
alter table alum.engagement_setting enable row level security;
drop policy if exists engagement_setting_read on alum.engagement_setting; create policy engagement_setting_read on alum.engagement_setting for select to authenticated using (alum.is_office(org_id));
revoke all on alum.engagement_setting from public, anon, authenticated;
grant select on alum.engagement_setting to authenticated; grant all on alum.engagement_setting to service_role;

create or replace function alum.engagement_setting_save(p_org uuid, p_event integer, p_mentor integer, p_donation integer, p_job integer, p_profile integer, p_months integer, p_leaderboard boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can change the engagement weights'; end if;
  insert into alum.engagement_setting (org_id, w_event, w_mentor, w_donation, w_job, w_profile, window_months, leaderboard_on)
  values (p_org, p_event, p_mentor, p_donation, p_job, p_profile, p_months, coalesce(p_leaderboard, false))
  on conflict (org_id) do update set w_event = excluded.w_event, w_mentor = excluded.w_mentor, w_donation = excluded.w_donation, w_job = excluded.w_job,
    w_profile = excluded.w_profile, window_months = excluded.window_months, leaderboard_on = excluded.leaderboard_on, updated_at = now();
end $$;

-- One set-based pass over the organisation (counts are capped so one very busy person cannot dwarf the rest).
create or replace function alum._engagement(p_org uuid) returns table (member_id bigint, full_name text, batch_year smallint, events integer, mentoring integer, donations integer, jobs integer, profile_pct integer, score integer)
language sql stable security definer set search_path = '' as $$
  with s as (select coalesce((select w_event from alum.engagement_setting where org_id = p_org), 5) we, coalesce((select w_mentor from alum.engagement_setting where org_id = p_org), 10) wm,
                    coalesce((select w_donation from alum.engagement_setting where org_id = p_org), 10) wd, coalesce((select w_job from alum.engagement_setting where org_id = p_org), 5) wj,
                    coalesce((select w_profile from alum.engagement_setting where org_id = p_org), 20) wp,
                    now() - make_interval(months => coalesce((select window_months from alum.engagement_setting where org_id = p_org), 12)) since),
  ev as (select r.member_id, count(*)::int n from alum.registration r join alum.event e on e.id = r.event_id, s
          where r.org_id = p_org and r.checked_in_at is not null and r.member_id is not null and e.starts_at >= s.since group by 1),
  mp as (select x.member_id, count(*)::int n from (select mentor_id member_id from alum.mentor_pair, s where org_id = p_org and status in ('active', 'completed', 'ended') and coalesce(started_at, created_at) >= s.since
                                                    union all select mentee_id from alum.mentor_pair, s where org_id = p_org and status in ('active', 'completed', 'ended') and coalesce(started_at, created_at) >= s.since) x group by 1),
  dn as (select d.member_id, count(*)::int n from alum.donation d, s where d.org_id = p_org and d.status = 'recorded' and not d.is_test and d.member_id is not null and d.donated_on >= s.since::date group by 1),
  jb as (select j.member_id, count(*)::int n from alum.job j, s where j.org_id = p_org and j.moderation = 'approved' and j.member_id is not null and j.created_at >= s.since group by 1)
  select m.id, m.full_name, m.batch_year, coalesce(ev.n, 0), coalesce(mp.n, 0), coalesce(dn.n, 0), coalesce(jb.n, 0),
         (100 * ((m.headline is not null)::int + (m.bio is not null)::int + (m.photo_key is not null)::int + (m.company is not null)::int + (m.job_title is not null)::int
                 + (m.city is not null)::int + (m.industry is not null)::int + (cardinality(m.skills) > 0)::int + (m.linkedin_url is not null)::int) / 9)::int,
         (least(coalesce(ev.n, 0), 10) * s.we + least(coalesce(mp.n, 0), 3) * s.wm + least(coalesce(dn.n, 0), 5) * s.wd + least(coalesce(jb.n, 0), 3) * s.wj
          + round(s.wp * ((m.headline is not null)::int + (m.bio is not null)::int + (m.photo_key is not null)::int + (m.company is not null)::int + (m.job_title is not null)::int
                 + (m.city is not null)::int + (m.industry is not null)::int + (cardinality(m.skills) > 0)::int + (m.linkedin_url is not null)::int) / 9.0))::int
    from alum.member m cross join s left join ev on ev.member_id = m.id left join mp on mp.member_id = m.id left join dn on dn.member_id = m.id left join jb on jb.member_id = m.id
   where m.org_id = p_org and m.status = 'verified' and m.kind = 'alumnus' and m.merged_into is null
$$;

-- Staff: the table, best first (pages of 100).
create or replace function alum.engagement_scores(p_org uuid, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read engagement scores'; end if;
  return coalesce((select jsonb_agg(to_jsonb(z) order by z.score desc, z.full_name) from (select * from alum._engagement(p_org) order by score desc, full_name limit 100 offset greatest(coalesce(p_offset, 0), 0)) z), '[]'::jsonb);
end $$;

create or replace function alum.engagement_my(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then return null; end if;
  return (select to_jsonb(z) - 'member_id' - 'full_name' - 'batch_year' from alum._engagement(p_org) z where z.member_id = v_me);
end $$;

-- Members see the top 20 only if the office switched it on, and each person appears only if they opted in.
create or replace function alum.engagement_leaderboard(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if alum.my_member(p_org) is null and not alum.is_office(p_org) then return '[]'::jsonb; end if;
  if not coalesce((select leaderboard_on from alum.engagement_setting where org_id = p_org), false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', z.full_name, 'batch_year', z.batch_year, 'score', z.score) order by z.score desc, z.full_name)
    from (select e.* from alum._engagement(p_org) e where e.score > 0 and alum._consented(p_org, e.member_id, 'leaderboard') order by e.score desc, e.full_name limit 20) z), '[]'::jsonb);
end $$;

-- A plain set of counts for accreditation notes.
create or replace function alum.engagement_summary(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read engagement scores'; end if;
  with e as (select * from alum._engagement(p_org))
  select jsonb_build_object('alumni', count(*), 'engaged', count(*) filter (where events + mentoring + donations + jobs > 0),
    'engaged_pct', case when count(*) > 0 then round(100.0 * count(*) filter (where events + mentoring + donations + jobs > 0) / count(*), 1) end,
    'avg_score', coalesce(round(avg(score), 1), 0), 'avg_profile_pct', coalesce(round(avg(profile_pct), 1), 0),
    'bands', jsonb_build_object('none', count(*) filter (where score = 0), 'low', count(*) filter (where score between 1 and 19), 'medium', count(*) filter (where score between 20 and 49), 'high', count(*) filter (where score >= 50)),
    'attended_events', count(*) filter (where events > 0), 'mentoring', count(*) filter (where mentoring > 0), 'donors', count(*) filter (where donations > 0), 'job_posters', count(*) filter (where jobs > 0),
    'window_months', coalesce((select window_months from alum.engagement_setting where org_id = p_org), 12)) into v from e;
  return v;
end $$;

-- ------------------------------------------------------------------ moderation queue: now with held group posts
create or replace function alum.moderation_queue(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can see this'; end if;
  return coalesce((select jsonb_agg(x order by x.at) from (
    select 'job' as kind, j.id::text as id, j.title as title, j.company as detail, null::text as who, j.created_at as at from alum.job j where j.org_id = p_org and j.moderation = 'pending'
    union all select 'achievement', p.id::text, p.title, left(p.body, 200), m.full_name, p.created_at from alum.post p left join alum.member m on m.id = p.member_id where p.org_id = p_org and p.status = 'pending'
    union all select 'group_post', g.id::text, 'Held group post', left(g.body, 200), m.full_name, g.created_at from alum.group_post g left join alum.member m on m.id = g.member_id where g.org_id = p_org and g.status = 'held'
    union all select 'group_report', r.id::text, 'Reported group post', r.reason, rp.full_name, r.created_at from alum.group_report r left join alum.member rp on rp.id = r.reporter_id where r.org_id = p_org and r.status = 'open'
    union all select 'photo', ph.id::text, coalesce(ph.caption, 'Event photo'), null, m.full_name, ph.created_at from alum.event_photo ph left join alum.member m on m.id = ph.member_id where ph.org_id = p_org and ph.status = 'pending'
    union all select 'business', b.id::text, b.name, b.industry, m.full_name, b.created_at from alum.business b left join alum.member m on m.id = b.member_id where b.org_id = p_org and b.status = 'pending'
    union all select 'yearbook', y.id::text, 'Yearbook entry', left(y.body, 200), m.full_name, y.created_at from alum.yearbook_entry y left join alum.member m on m.id = y.member_id where y.org_id = p_org and y.status = 'pending'
    union all select 'chat_report', c.id::text, 'Reported private message', c.reason, rp.full_name, c.created_at from alum.chat_report c join alum.member rp on rp.id = c.reporter_id where c.org_id = p_org and c.status = 'open'
  ) x), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ grants
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'alum'::regnamespace and p.oid not in (select oid from _e_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.proname = 'committee_public' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
  grant execute on function alum._committee_current(uuid, bigint) to authenticated;
end $g$;
-- the audit trigger must stay off the ballot table even though the event trigger attaches it on creation
drop trigger if exists audit_change on alum.election_ballot;

notify pgrst, 'reload schema';
commit;
