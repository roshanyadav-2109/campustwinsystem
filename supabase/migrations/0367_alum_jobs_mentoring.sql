-- Eternity Alumni, package C (3/3): jobs with moderation, referrals, saved jobs; mentorship (profiles, requests, matching, pairs, sessions).
--
-- Jobs: alumni post, new posts wait for the office (or are approved at once when the office opts in for verified alumni).
-- Referral requests: an alumnus or student asks the poster; the poster accepts or declines; nothing about hiring is promised.
-- Mentorship: mentors opt in with a profile; mentees ask; SQL scores the top ten; the mentor accepts; pairs run sessions
-- with notes that are private to each side. The office coordinator sees pairs, quiet pairs and hours (never the notes).
begin;

-- ------------------------------------------------------------------ jobs
alter table alum.job
  add column if not exists job_type        text not null default 'job',
  add column if not exists industry        text check (industry is null or char_length(industry) <= 80),
  add column if not exists experience      text check (experience is null or char_length(experience) <= 60),
  add column if not exists remote          text not null default 'onsite',
  add column if not exists moderation      text not null default 'pending',
  add column if not exists reject_reason   text check (reject_reason is null or char_length(reject_reason) <= 300),
  add column if not exists moderated_by    uuid,
  add column if not exists moderated_at    timestamptz;
do $c$
begin
  begin alter table alum.job add constraint job_type_check check (job_type in ('job', 'internship', 'referral_offer')); exception when duplicate_object then null; end;
  begin alter table alum.job add constraint job_remote_check check (remote in ('onsite', 'hybrid', 'remote')); exception when duplicate_object then null; end;
  begin alter table alum.job add constraint job_moderation_check check (moderation in ('pending', 'approved', 'rejected')); exception when duplicate_object then null; end;
end $c$;
update alum.job set moderation = 'approved', moderated_at = coalesce(moderated_at, created_at) where moderation = 'pending' and created_at < now() - interval '0 seconds' and moderated_at is null and member_id is null;
update alum.job set moderation = 'approved', moderated_at = coalesce(moderated_at, created_at) where moderation = 'pending' and moderated_at is null;
create index if not exists job_org_feed on alum.job (org_id, moderation, status, created_at desc);

-- New posts: the office and moderators publish at once; verified alumni too when the office has opted in; otherwise they wait.
-- Alumni can never set their own moderation fields; editing a live post sends it back for review unless auto-approve is on.
create or replace function alum.job_rules() returns trigger
language plpgsql set search_path = '' as $$
declare v_office boolean; v_auto boolean;
begin
  v_office := alum.has_role(new.org_id, 'office_admin') or alum.has_role(new.org_id, 'moderator');
  v_auto := coalesce((select s.jobs_auto_approve from alum.community_setting s where s.org_id = new.org_id), false) and alum.my_member(new.org_id) is not null;
  if tg_op = 'INSERT' then
    if v_office or v_auto then new.moderation := 'approved'; new.moderated_at := now(); new.moderated_by := auth.uid();
    else new.moderation := 'pending'; new.moderated_at := null; new.moderated_by := null; new.reject_reason := null; end if;
  elsif not v_office then
    new.moderation := old.moderation; new.moderated_at := old.moderated_at; new.moderated_by := old.moderated_by; new.reject_reason := old.reject_reason;
    if (new.title, new.company, new.description, new.apply_url, new.location, new.job_type) is distinct from (old.title, old.company, old.description, old.apply_url, old.location, old.job_type)
       and new.moderation = 'approved' and not v_auto then new.moderation := 'pending'; new.moderated_at := null; end if;
    new.member_id := old.member_id;
  end if;
  return new;
end $$;
drop trigger if exists job_rules on alum.job;
create trigger job_rules before insert or update on alum.job for each row execute function alum.job_rules();

drop policy if exists job_read on alum.job;
create policy job_read on alum.job for select to authenticated using (
  (moderation = 'approved' and alum.role(org_id) is not null) or member_id = alum.my_member(org_id) or alum.is_office(org_id) or alum.has_role(org_id, 'moderator'));
drop policy if exists job_staff on alum.job;
create policy job_staff on alum.job for all to authenticated
  using (alum.has_role(org_id, 'office_admin') or alum.has_role(org_id, 'moderator')) with check (alum.has_role(org_id, 'office_admin') or alum.has_role(org_id, 'moderator'));
-- job_own (the poster edits their own posts) stays as it was in 0057

create or replace function alum.job_moderate(p_job bigint, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare j alum.job;
begin
  select * into j from alum.job where id = p_job;
  if j.id is null then raise exception 'Post not found'; end if;
  if not (alum.has_role(j.org_id, 'office_admin') or alum.has_role(j.org_id, 'moderator')) then raise exception 'You cannot moderate jobs'; end if;
  if not p_approve and char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Give a reason'; end if;
  update alum.job set moderation = case when p_approve then 'approved' else 'rejected' end, reject_reason = case when p_approve then null else left(btrim(p_reason), 300) end,
    moderated_by = auth.uid(), moderated_at = now() where id = j.id;
  if j.member_id is not null then perform alum.notify(j.org_id, j.member_id, case when p_approve then 'job_approved' else 'job_rejected' end, j.id::text); end if;
end $$;

create table if not exists alum.saved_job (
  org_id    uuid not null references core.organisation(id) on delete cascade,
  job_id    bigint not null references alum.job(id) on delete cascade,
  member_id bigint not null,
  saved_at  timestamptz not null default now(),
  primary key (job_id, member_id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
alter table alum.saved_job enable row level security;
drop policy if exists saved_job_own on alum.saved_job;
create policy saved_job_own on alum.saved_job for all to authenticated
  using (member_id = alum.my_member(org_id)) with check (member_id = alum.my_member(org_id));
grant select, insert, delete on alum.saved_job to authenticated;
grant all on alum.saved_job to service_role;

create table if not exists alum.referral_request (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  job_id       bigint not null references alum.job(id) on delete cascade,
  member_id    bigint not null,
  message      text not null check (char_length(btrim(message)) between 1 and 1000),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  response     text check (response is null or char_length(response) <= 500),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  unique (job_id, member_id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists referral_request_member on alum.referral_request (org_id, member_id, created_at desc);
alter table alum.referral_request enable row level security;
drop policy if exists referral_read on alum.referral_request;
create policy referral_read on alum.referral_request for select to authenticated using (
  member_id = alum.my_member(org_id) or alum.is_office(org_id)
  or exists (select 1 from alum.job j where j.id = referral_request.job_id and j.member_id = alum.my_member(j.org_id)));
grant select on alum.referral_request to authenticated;
grant all on alum.referral_request to service_role;

create or replace function alum.referral_ask(p_job bigint, p_message text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare j alum.job; v_m bigint; v_id bigint;
begin
  select * into j from alum.job where id = p_job;
  if j.id is null or j.moderation <> 'approved' or j.status <> 'open' then raise exception 'This post is not open'; end if;
  v_m := alum.my_member(j.org_id);
  if v_m is null then raise exception 'Only verified alumni and students can ask'; end if;
  if j.member_id is null then raise exception 'This post was made by the alumni office. Use the apply link'; end if;
  if j.member_id = v_m then raise exception 'This is your own post'; end if;
  if char_length(btrim(coalesce(p_message, ''))) < 1 then raise exception 'Write a short note to the poster'; end if;
  if (select count(*) from alum.referral_request r where r.org_id = j.org_id and r.member_id = v_m and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have asked for many referrals today. Please try again tomorrow';
  end if;
  insert into alum.referral_request (org_id, job_id, member_id, message) values (j.org_id, j.id, v_m, left(btrim(p_message), 1000)) returning id into v_id;
  perform alum.notify(j.org_id, j.member_id, 'referral_asked', v_id::text);
  return v_id;
exception when unique_violation then raise exception 'You have already asked for a referral for this post';
end $$;

create or replace function alum.referral_decide(p_id bigint, p_accept boolean, p_response text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r alum.referral_request; j alum.job;
begin
  select * into r from alum.referral_request where id = p_id;
  if r.id is null then raise exception 'Request not found'; end if;
  select * into j from alum.job where id = r.job_id;
  if not (j.member_id is not null and j.member_id = alum.my_member(j.org_id)) and not alum.has_role(j.org_id, 'office_admin') then raise exception 'Only the poster can answer'; end if;
  if r.status <> 'pending' then raise exception 'Already answered'; end if;
  update alum.referral_request set status = case when p_accept then 'accepted' else 'declined' end, response = left(nullif(btrim(coalesce(p_response, '')), ''), 500), decided_at = now() where id = r.id;
  perform alum.notify(r.org_id, r.member_id, 'referral_answered', r.id::text);
end $$;

create or replace function alum.referral_withdraw(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r alum.referral_request;
begin
  select * into r from alum.referral_request where id = p_id;
  if r.id is null or r.member_id is distinct from alum.my_member(r.org_id) then raise exception 'Request not found'; end if;
  update alum.referral_request set status = 'withdrawn', decided_at = now() where id = r.id and status = 'pending';
end $$;

-- Requests the poster has received (mine = false) or the ones I made (mine = true). Asker names are shown to the poster they asked.
create or replace function alum.referral_list(p_org uuid, p_mine boolean default false, p_job bigint default null)
returns table (id bigint, job_id bigint, job_title text, company text, member_id bigint, asker text, asker_batch smallint, message text, status text, response text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select r.id, r.job_id, j.title, j.company, r.member_id, m.full_name, m.batch_year, r.message, r.status, r.response, r.created_at
    from alum.referral_request r join alum.job j on j.id = r.job_id join alum.member m on m.org_id = r.org_id and m.id = r.member_id
    where r.org_id = p_org and (p_job is null or r.job_id = p_job)
      and ((p_mine and r.member_id = v_m) or (not p_mine and (j.member_id = v_m or alum.has_role(p_org, 'office_admin'))))
    order by r.created_at desc limit 200;
end $$;

-- The job board: filters, saved flag, my referral state, poster name for alumni posts. Pagination 30.
create or replace function alum.job_board(p_org uuid, p_q text default null, p_type text default null, p_remote text default null, p_industry text default null,
                                          p_mine boolean default false, p_saved boolean default false, p_limit int default 30, p_offset int default 0)
returns table (id bigint, title text, company text, location text, job_type text, industry text, experience text, remote text, apply_url text, description text,
               closes_on date, status text, moderation text, reject_reason text, poster_id bigint, poster text, poster_batch smallint, mine boolean, saved boolean, my_referral text, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_q text := nullif(replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_'), '');
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select j.id, j.title, j.company, j.location, j.job_type, j.industry, j.experience, j.remote, j.apply_url, j.description, j.closes_on, j.status, j.moderation,
           case when j.member_id = v_m or alum.is_office(p_org) then j.reject_reason end, j.member_id, m.full_name, m.batch_year, (j.member_id is not null and j.member_id = v_m),
           exists (select 1 from alum.saved_job s where s.job_id = j.id and s.member_id = v_m),
           (select r.status from alum.referral_request r where r.job_id = j.id and r.member_id = v_m), j.created_at, count(*) over ()
    from alum.job j left join alum.member m on m.org_id = j.org_id and m.id = j.member_id
    where j.org_id = p_org
      and ((j.moderation = 'approved' and j.status = 'open' and (j.closes_on is null or j.closes_on >= alum.today())) or (p_mine and j.member_id = v_m) or alum.is_office(p_org))
      and (not p_mine or j.member_id = v_m)
      and (not p_saved or exists (select 1 from alum.saved_job s where s.job_id = j.id and s.member_id = v_m))
      and (v_q is null or j.title ilike '%' || v_q || '%' or j.company ilike '%' || v_q || '%' or j.location ilike '%' || v_q || '%')
      and (p_type is null or j.job_type = p_type) and (p_remote is null or j.remote = p_remote) and (p_industry is null or j.industry ilike p_industry)
    order by j.created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ------------------------------------------------------------------ mentorship
create table if not exists alum.mentor_profile (
  org_id        uuid not null references core.organisation(id) on delete cascade,
  member_id     bigint not null,
  topics        text[] not null default '{}' check (cardinality(topics) <= 12),
  about         text check (about is null or char_length(about) <= 600),
  availability  text check (availability is null or char_length(availability) <= 200),
  capacity      integer not null default 2 check (capacity between 1 and 10),
  active        boolean not null default true,
  updated_at    timestamptz not null default now(),
  primary key (org_id, member_id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create table if not exists alum.mentor_program (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  starts_on  date not null,
  ends_on    date not null,
  rules      jsonb not null default '{}',
  status     text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  unique (org_id, id)
);
create table if not exists alum.mentee_request (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null,
  topic      text not null check (char_length(btrim(topic)) between 1 and 120),
  message    text check (message is null or char_length(message) <= 800),
  status     text not null default 'open' check (status in ('open', 'matched', 'closed')),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists mentee_request_member on alum.mentee_request (org_id, member_id, status);
create table if not exists alum.mentor_pair (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  program_id   bigint,
  request_id   bigint,
  mentor_id    bigint not null,
  mentee_id    bigint not null,
  status       text not null default 'requested' check (status in ('requested', 'active', 'completed', 'ended', 'declined')),
  goals        text check (goals is null or char_length(goals) <= 1000),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ended_at     timestamptz,
  check (mentor_id <> mentee_id),
  unique (org_id, id),
  foreign key (org_id, program_id) references alum.mentor_program (org_id, id) on delete set null (program_id),
  foreign key (org_id, request_id) references alum.mentee_request (org_id, id) on delete set null (request_id),
  foreign key (org_id, mentor_id) references alum.member (org_id, id) on delete cascade,
  foreign key (org_id, mentee_id) references alum.member (org_id, id) on delete cascade
);
create unique index if not exists mentor_pair_live on alum.mentor_pair (mentor_id, mentee_id) where status in ('requested', 'active');
create index if not exists mentor_pair_mentor on alum.mentor_pair (org_id, mentor_id, status);
create index if not exists mentor_pair_mentee on alum.mentor_pair (org_id, mentee_id, status);
create table if not exists alum.mentor_session (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  pair_id      bigint not null,
  scheduled_at timestamptz not null,
  mode         text not null default 'online' check (mode in ('online', 'phone', 'in_person')),
  minutes      integer not null default 30 check (minutes between 5 and 480),
  status       text not null default 'planned' check (status in ('planned', 'done', 'cancelled', 'missed')),
  created_by   bigint,
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, pair_id) references alum.mentor_pair (org_id, id) on delete cascade
);
create index if not exists mentor_session_pair on alum.mentor_session (org_id, pair_id, scheduled_at desc);
create table if not exists alum.mentor_session_note (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  session_id bigint not null,
  side       text not null check (side in ('mentor', 'mentee')),
  member_id  bigint not null,
  body       text not null check (char_length(body) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (session_id, side),
  foreign key (org_id, session_id) references alum.mentor_session (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create table if not exists alum.mentor_feedback (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  pair_id    bigint not null,
  side       text not null check (side in ('mentor', 'mentee')),
  member_id  bigint not null,
  rating     integer check (rating between 1 and 5),
  body       text check (body is null or char_length(body) <= 1500),
  created_at timestamptz not null default now(),
  primary key (pair_id, side),
  foreign key (org_id, pair_id) references alum.mentor_pair (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);

-- who is in a pair
create or replace function alum._pair_party(p_org uuid, p_pair bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.mentor_pair p where p.org_id = p_org and p.id = p_pair and alum.my_member(p_org) in (p.mentor_id, p.mentee_id))
$$;

alter table alum.mentor_profile enable row level security; alter table alum.mentor_program enable row level security; alter table alum.mentee_request enable row level security;
alter table alum.mentor_pair enable row level security; alter table alum.mentor_session enable row level security; alter table alum.mentor_session_note enable row level security;
alter table alum.mentor_feedback enable row level security;
drop policy if exists mentor_profile_read on alum.mentor_profile;
create policy mentor_profile_read on alum.mentor_profile for select to authenticated using (member_id = alum.my_member(org_id) or alum.is_office(org_id));
drop policy if exists mentor_program_read on alum.mentor_program;
create policy mentor_program_read on alum.mentor_program for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists mentor_program_ins on alum.mentor_program;
create policy mentor_program_ins on alum.mentor_program for insert to authenticated with check (alum.has_role(org_id, 'office_admin'));
drop policy if exists mentor_program_upd on alum.mentor_program;
create policy mentor_program_upd on alum.mentor_program for update to authenticated using (alum.has_role(org_id, 'office_admin')) with check (alum.has_role(org_id, 'office_admin'));
drop policy if exists mentee_request_read on alum.mentee_request;
create policy mentee_request_read on alum.mentee_request for select to authenticated using (member_id = alum.my_member(org_id) or alum.is_office(org_id));
drop policy if exists mentor_pair_read on alum.mentor_pair;
create policy mentor_pair_read on alum.mentor_pair for select to authenticated using (alum.my_member(org_id) in (mentor_id, mentee_id) or alum.is_office(org_id));
drop policy if exists mentor_session_read on alum.mentor_session;
create policy mentor_session_read on alum.mentor_session for select to authenticated using (alum._pair_party(org_id, pair_id) or alum.is_office(org_id));
drop policy if exists mentor_note_read on alum.mentor_session_note;
create policy mentor_note_read on alum.mentor_session_note for select to authenticated using (member_id = alum.my_member(org_id));
drop policy if exists mentor_feedback_read on alum.mentor_feedback;
create policy mentor_feedback_read on alum.mentor_feedback for select to authenticated using (member_id = alum.my_member(org_id) or alum.is_office(org_id));
grant select on alum.mentor_profile, alum.mentor_program, alum.mentee_request, alum.mentor_pair, alum.mentor_session, alum.mentor_session_note, alum.mentor_feedback to authenticated;
grant insert, update on alum.mentor_program to authenticated;
grant all on alum.mentor_profile, alum.mentor_program, alum.mentee_request, alum.mentor_pair, alum.mentor_session, alum.mentor_session_note, alum.mentor_feedback to service_role;

create or replace function alum._mentoring_on(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.mentoring_on from alum.community_setting s where s.org_id = p_org), true)
$$;

create or replace function alum.mentor_profile_save(p_org uuid, p_topics text[], p_about text, p_availability text, p_capacity int, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_topics text[];
begin
  if v_m is null then raise exception 'Only verified alumni can mentor'; end if;
  if not alum._mentoring_on(p_org) then raise exception 'Mentoring is switched off'; end if;
  if (select kind from alum.member where id = v_m) <> 'alumnus' then raise exception 'Students cannot be mentors'; end if;
  select coalesce(array_agg(distinct lower(btrim(x))) filter (where btrim(x) <> ''), '{}') into v_topics from unnest(coalesce(p_topics, '{}')) x;
  if cardinality(v_topics) = 0 and coalesce(p_active, true) then raise exception 'Add at least one topic you can help with'; end if;
  insert into alum.mentor_profile (org_id, member_id, topics, about, availability, capacity, active)
  values (p_org, v_m, v_topics, left(nullif(btrim(coalesce(p_about, '')), ''), 600), left(nullif(btrim(coalesce(p_availability, '')), ''), 200), least(greatest(coalesce(p_capacity, 2), 1), 10), coalesce(p_active, true))
  on conflict (org_id, member_id) do update set topics = excluded.topics, about = excluded.about, availability = excluded.availability, capacity = excluded.capacity, active = excluded.active, updated_at = now();
end $$;

create or replace function alum.mentee_request_create(p_org uuid, p_topic text, p_message text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_id bigint;
begin
  if v_m is null then raise exception 'Only verified alumni and students can ask for a mentor'; end if;
  if not alum._mentoring_on(p_org) then raise exception 'Mentoring is switched off'; end if;
  if char_length(btrim(coalesce(p_topic, ''))) < 1 then raise exception 'Say what you want help with'; end if;
  if (select count(*) from alum.mentee_request r where r.org_id = p_org and r.member_id = v_m and r.status = 'open') >= 3 then raise exception 'You already have three open requests'; end if;
  insert into alum.mentee_request (org_id, member_id, topic, message) values (p_org, v_m, left(btrim(p_topic), 120), left(nullif(btrim(coalesce(p_message, '')), ''), 800)) returning id into v_id;
  return v_id;
end $$;

create or replace function alum.mentee_request_close(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update alum.mentee_request set status = 'closed' where id = p_id and status = 'open' and member_id = alum.my_member(org_id);
  if not found then raise exception 'Request not found'; end if;
end $$;

-- Top ten mentors for a request: topic match (5 each exact, 2 partial), same programme 2, same industry 2, same city 1; only active, with room.
create or replace function alum.mentor_suggest(p_request bigint, p_limit int default 10)
returns table (mentor_id bigint, full_name text, batch_year smallint, programme text, city text, company text, job_title text, topics text[], about text, availability text, room int, score int)
language plpgsql stable security definer set search_path = '' as $$
declare q alum.mentee_request; me alum.member; v_topic text; v_ind text;
begin
  select * into q from alum.mentee_request where id = p_request;
  if q.id is null then return; end if;
  if q.member_id is distinct from alum.my_member(q.org_id) and not alum.has_role(q.org_id, 'office_admin') then return; end if;
  select * into me from alum.member where org_id = q.org_id and id = q.member_id;
  v_topic := lower(btrim(q.topic)); v_ind := lower(coalesce(to_jsonb(me) ->> 'industry', ''));
  return query
    select m.id, m.full_name, m.batch_year,
           m.programme, case when alum.can_view_field(q.org_id, m.id, 'city') then m.city end,
           case when alum.can_view_field(q.org_id, m.id, 'employer') then m.company end, case when alum.can_view_field(q.org_id, m.id, 'employer') then m.job_title end,
           p.topics, p.about, p.availability,
           p.capacity - (select count(*)::int from alum.mentor_pair x where x.mentor_id = m.id and x.status in ('requested', 'active')),
           (select count(*) * 5 from unnest(p.topics) t where t = v_topic)::int
           + (select count(*) * 2 from unnest(p.topics) t where t <> v_topic and (t like '%' || v_topic || '%' or v_topic like '%' || t || '%'))::int
           + case when me.programme is not null and lower(m.programme) = lower(me.programme) then 2 else 0 end
           + case when v_ind <> '' and lower(coalesce(to_jsonb(m) ->> 'industry', '')) = v_ind then 2 else 0 end
           + case when me.city is not null and lower(m.city) = lower(me.city) then 1 else 0 end
    from alum.mentor_profile p join alum.member m on m.org_id = p.org_id and m.id = p.member_id
    where p.org_id = q.org_id and p.active and m.status = 'verified' and m.kind = 'alumnus' and m.id <> q.member_id
      and p.capacity > (select count(*) from alum.mentor_pair x where x.mentor_id = m.id and x.status in ('requested', 'active'))
      and not exists (select 1 from alum.mentor_pair x where x.mentor_id = m.id and x.mentee_id = q.member_id and x.status in ('requested', 'active'))
    order by 12 desc, m.full_name limit least(greatest(coalesce(p_limit, 10), 1), 10);
end $$;

-- The mentee picks a mentor from the suggestions: a request to that mentor.
create or replace function alum.mentor_pair_request(p_request bigint, p_mentor bigint, p_goals text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare q alum.mentee_request; v_id bigint; v_prog bigint;
begin
  select * into q from alum.mentee_request where id = p_request and status = 'open';
  if q.id is null or q.member_id is distinct from alum.my_member(q.org_id) then raise exception 'Request not found'; end if;
  if not exists (select 1 from alum.mentor_profile p join alum.member m on m.org_id = p.org_id and m.id = p.member_id
                 where p.org_id = q.org_id and p.member_id = p_mentor and p.active and m.status = 'verified' and m.kind = 'alumnus'
                   and p.capacity > (select count(*) from alum.mentor_pair x where x.mentor_id = p_mentor and x.status in ('requested', 'active'))) then
    raise exception 'That mentor has no room right now';
  end if;
  select id into v_prog from alum.mentor_program where org_id = q.org_id and status = 'open' and current_date between starts_on and ends_on order by starts_on desc limit 1;
  insert into alum.mentor_pair (org_id, program_id, request_id, mentor_id, mentee_id, goals) values (q.org_id, v_prog, q.id, p_mentor, q.member_id, left(nullif(btrim(coalesce(p_goals, '')), ''), 1000)) returning id into v_id;
  perform alum.notify(q.org_id, p_mentor, 'mentor_requested', v_id::text);
  return v_id;
exception when unique_violation then raise exception 'You have already asked this mentor';
end $$;

-- The office pairs two people directly (active at once).
create or replace function alum.mentor_pair_create(p_org uuid, p_mentor bigint, p_mentee bigint, p_goals text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_prog bigint;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can pair people'; end if;
  if not exists (select 1 from alum.member m where m.org_id = p_org and m.id = p_mentor and m.status = 'verified' and m.kind = 'alumnus') then raise exception 'The mentor must be a verified alumnus'; end if;
  if not exists (select 1 from alum.member m where m.org_id = p_org and m.id = p_mentee and m.status = 'verified') then raise exception 'The mentee must be a verified member'; end if;
  select id into v_prog from alum.mentor_program where org_id = p_org and status = 'open' and current_date between starts_on and ends_on order by starts_on desc limit 1;
  insert into alum.mentor_pair (org_id, program_id, mentor_id, mentee_id, status, started_at, goals) values (p_org, v_prog, p_mentor, p_mentee, 'active', now(), left(nullif(btrim(coalesce(p_goals, '')), ''), 1000)) returning id into v_id;
  perform alum.notify(p_org, p_mentor, 'mentor_paired', v_id::text); perform alum.notify(p_org, p_mentee, 'mentor_paired', v_id::text);
  return v_id;
exception when unique_violation then raise exception 'These two are already paired';
end $$;

create or replace function alum.mentor_pair_respond(p_pair bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.mentor_pair;
begin
  select * into p from alum.mentor_pair where id = p_pair for update;
  if p.id is null or p.mentor_id is distinct from alum.my_member(p.org_id) then raise exception 'Request not found'; end if;
  if p.status <> 'requested' then raise exception 'Already answered'; end if;
  if p_accept then
    if (select count(*) from alum.mentor_pair x where x.mentor_id = p.mentor_id and x.status = 'active') >= coalesce((select capacity from alum.mentor_profile where org_id = p.org_id and member_id = p.mentor_id), 0) then
      raise exception 'You are at your mentee limit';
    end if;
    update alum.mentor_pair set status = 'active', started_at = now() where id = p.id;
    update alum.mentee_request set status = 'matched' where id = p.request_id and status = 'open';
  else
    update alum.mentor_pair set status = 'declined', ended_at = now() where id = p.id;
  end if;
  perform alum.notify(p.org_id, p.mentee_id, case when p_accept then 'mentor_accepted' else 'mentor_declined' end, p.id::text);
end $$;

-- Either person or the office ends a pair; feedback is optional and private to the side that wrote it (the office sees ratings).
create or replace function alum.mentor_pair_end(p_pair bigint, p_completed boolean, p_rating int default null, p_feedback text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.mentor_pair; v_me bigint; v_side text;
begin
  select * into p from alum.mentor_pair where id = p_pair for update;
  if p.id is null then raise exception 'Pair not found'; end if;
  v_me := alum.my_member(p.org_id);
  if v_me is distinct from p.mentor_id and v_me is distinct from p.mentee_id and not alum.has_role(p.org_id, 'office_admin') then raise exception 'Pair not found'; end if;
  if p.status <> 'active' then raise exception 'This pair is not active'; end if;
  update alum.mentor_pair set status = case when p_completed then 'completed' else 'ended' end, ended_at = now() where id = p.id;
  v_side := case when v_me = p.mentor_id then 'mentor' when v_me = p.mentee_id then 'mentee' end;
  if v_side is not null and (p_rating is not null or nullif(btrim(coalesce(p_feedback, '')), '') is not null) then
    insert into alum.mentor_feedback (org_id, pair_id, side, member_id, rating, body) values (p.org_id, p.id, v_side, v_me, p_rating, left(nullif(btrim(coalesce(p_feedback, '')), ''), 1500))
    on conflict (pair_id, side) do update set rating = excluded.rating, body = excluded.body;
  end if;
end $$;

create or replace function alum.mentor_session_add(p_pair bigint, p_when timestamptz, p_mode text default 'online', p_minutes int default 30) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p alum.mentor_pair; v_id bigint;
begin
  select * into p from alum.mentor_pair where id = p_pair;
  if p.id is null or alum.my_member(p.org_id) not in (p.mentor_id, p.mentee_id) then raise exception 'Pair not found'; end if;
  if p.status <> 'active' then raise exception 'This pair is not active'; end if;
  insert into alum.mentor_session (org_id, pair_id, scheduled_at, mode, minutes, created_by) values (p.org_id, p.id, p_when, coalesce(p_mode, 'online'), coalesce(p_minutes, 30), alum.my_member(p.org_id)) returning id into v_id;
  perform alum.notify(p.org_id, case when alum.my_member(p.org_id) = p.mentor_id then p.mentee_id else p.mentor_id end, 'mentor_session', v_id::text);
  return v_id;
end $$;

create or replace function alum.mentor_session_set(p_session bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare s alum.mentor_session;
begin
  select * into s from alum.mentor_session where id = p_session;
  if s.id is null or not alum._pair_party(s.org_id, s.pair_id) then raise exception 'Session not found'; end if;
  if p_status not in ('planned', 'done', 'cancelled', 'missed') then raise exception 'Unknown status'; end if;
  update alum.mentor_session set status = p_status where id = s.id;
end $$;

create or replace function alum.mentor_note_save(p_session bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare s alum.mentor_session; p alum.mentor_pair; v_me bigint;
begin
  select * into s from alum.mentor_session where id = p_session;
  if s.id is null then raise exception 'Session not found'; end if;
  select * into p from alum.mentor_pair where id = s.pair_id;
  v_me := alum.my_member(s.org_id);
  if v_me is null or v_me not in (p.mentor_id, p.mentee_id) then raise exception 'Session not found'; end if;
  insert into alum.mentor_session_note (org_id, session_id, side, member_id, body) values (s.org_id, s.id, case when v_me = p.mentor_id then 'mentor' else 'mentee' end, v_me, left(coalesce(p_body, ''), 2000))
  on conflict (session_id, side) do update set body = excluded.body, updated_at = now();
end $$;

-- My pairs with the other person's name (the people agreed by taking part).
create or replace function alum.mentor_my_pairs(p_org uuid)
returns table (pair_id bigint, status text, i_am text, other_id bigint, other_name text, other_batch smallint, goals text, started_at timestamptz, sessions bigint, last_session timestamptz, next_session timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if v_m is null then return; end if;
  return query
    select p.id, p.status, case when p.mentor_id = v_m then 'mentor' else 'mentee' end, o.id, o.full_name, o.batch_year, p.goals, p.started_at,
           (select count(*) from alum.mentor_session s where s.pair_id = p.id and s.status = 'done'),
           (select max(s.scheduled_at) from alum.mentor_session s where s.pair_id = p.id and s.status = 'done'),
           (select min(s.scheduled_at) from alum.mentor_session s where s.pair_id = p.id and s.status = 'planned' and s.scheduled_at > now()), p.created_at
    from alum.mentor_pair p join alum.member o on o.org_id = p.org_id and o.id = case when p.mentor_id = v_m then p.mentee_id else p.mentor_id end
    where p.org_id = p_org and v_m in (p.mentor_id, p.mentee_id) order by (p.status = 'active') desc, p.created_at desc limit 100;
end $$;

-- Mentor requests waiting for me.
create or replace function alum.mentor_inbox(p_org uuid)
returns table (pair_id bigint, mentee_id bigint, mentee_name text, mentee_batch smallint, mentee_programme text, topic text, message text, goals text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if v_m is null then return; end if;
  return query
    select p.id, p.mentee_id, m.full_name, m.batch_year, m.programme, r.topic, r.message, p.goals, p.created_at
    from alum.mentor_pair p join alum.member m on m.org_id = p.org_id and m.id = p.mentee_id left join alum.mentee_request r on r.org_id = p.org_id and r.id = p.request_id
    where p.org_id = p_org and p.mentor_id = v_m and p.status = 'requested' order by p.created_at limit 50;
end $$;

-- Office coordinator: pairs, quiet pairs (active 14+ days with no session in 30), hours. Never the notes.
create or replace function alum.mentor_coordinator(p_org uuid, p_status text default null)
returns table (pair_id bigint, status text, mentor_id bigint, mentor_name text, mentee_id bigint, mentee_name text, program text, started_at timestamptz, sessions bigint, hours numeric, last_session timestamptz, quiet boolean, total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.is_office(p_org) then return; end if;
  return query
    select p.id, p.status, p.mentor_id, a.full_name, p.mentee_id, b.full_name, g.name, p.started_at,
           coalesce(x.n, 0), round(coalesce(x.mins, 0) / 60.0, 1), x.last,
           (p.status = 'active' and p.started_at < now() - interval '14 days' and coalesce(x.last, p.started_at) < now() - interval '30 days'), count(*) over ()
    from alum.mentor_pair p join alum.member a on a.org_id = p.org_id and a.id = p.mentor_id join alum.member b on b.org_id = p.org_id and b.id = p.mentee_id
    left join alum.mentor_program g on g.org_id = p.org_id and g.id = p.program_id
    left join lateral (select count(*) n, sum(s.minutes) mins, max(s.scheduled_at) last from alum.mentor_session s where s.pair_id = p.id and s.status = 'done') x on true
    where p.org_id = p_org and (p_status is null or p.status = p_status) order by p.created_at desc limit 500;
end $$;

-- ------------------------------------------------------------------ grants
do $g$
declare f text;
begin
  foreach f in array array[
    'alum.job_moderate(bigint,boolean,text)', 'alum.referral_ask(bigint,text)', 'alum.referral_decide(bigint,boolean,text)', 'alum.referral_withdraw(bigint)',
    'alum.referral_list(uuid,boolean,bigint)', 'alum.job_board(uuid,text,text,text,text,boolean,boolean,int,int)',
    'alum.mentor_profile_save(uuid,text[],text,text,int,boolean)', 'alum.mentee_request_create(uuid,text,text)', 'alum.mentee_request_close(bigint)',
    'alum.mentor_suggest(bigint,int)', 'alum.mentor_pair_request(bigint,bigint,text)', 'alum.mentor_pair_create(uuid,bigint,bigint,text)', 'alum.mentor_pair_respond(bigint,boolean)',
    'alum.mentor_pair_end(bigint,boolean,int,text)', 'alum.mentor_session_add(bigint,timestamptz,text,int)', 'alum.mentor_session_set(bigint,text)', 'alum.mentor_note_save(bigint,text)',
    'alum.mentor_my_pairs(uuid)', 'alum.mentor_inbox(uuid)', 'alum.mentor_coordinator(uuid,text)', 'alum._pair_party(uuid,bigint)', 'alum._mentoring_on(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $g$;

select alum.audit_attach(t) from unnest(array['alum.saved_job', 'alum.referral_request', 'alum.mentor_profile', 'alum.mentor_program', 'alum.mentee_request', 'alum.mentor_pair',
  'alum.mentor_session', 'alum.mentor_session_note', 'alum.mentor_feedback']::regclass[]) t;
do $w$
begin
  if to_regprocedure('alum.attach_write_guard(regclass)') is not null then
    perform alum.attach_write_guard(t) from unnest(array['alum.saved_job', 'alum.referral_request', 'alum.mentor_profile', 'alum.mentor_program', 'alum.mentee_request', 'alum.mentor_pair',
      'alum.mentor_session', 'alum.mentor_session_note', 'alum.mentor_feedback']::regclass[]) t;
  end if;
end $w$;

commit;
