-- 0370: Eternity Alumni, package E (1/5): news and announcements, achievements, notifications (real alum.notify), newsletter archive and outbox,
-- messaging (1:1, chapter groups, mentor pairs), surveys (NAAC alumni feedback template, career tracer), member sanctions and the moderation queue.
--
-- Email stays OFF: the newsletter is an in-app archive plus a notification; outbox rows are queued, never sent.
-- Private by design: chat bodies and anonymous survey answers are never written to the audit trail (their writers set alum.quiet and the audit
-- triggers are dropped on alum.chat_message and alum.survey_response); staff read a chat message only through a report (logged).
-- Anonymous surveys keep "who answered" (alum.survey_done) apart from "what was answered" (alum.survey_response.member_id is null).
-- Idempotent. Needs 0361 to 0367.
begin;

create temp table _e_before on commit drop as select oid from pg_proc where pronamespace = 'alum'::regnamespace;

-- ------------------------------------------------------------------ sanctions (mute or suspend a member's community voice)
create table if not exists alum.member_sanction (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null references alum.member(id) on delete cascade,
  kind       text not null check (kind in ('mute', 'suspend')),
  reason     text not null check (char_length(btrim(reason)) between 1 and 300),
  until      timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  lifted_at  timestamptz,
  lifted_by  uuid
);
create index if not exists alum_sanction_member on alum.member_sanction (org_id, member_id) where lifted_at is null;

-- The signed-in verified alumnus, unless muted or suspended (used by every write that speaks for the member).
create or replace function alum._me(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select m.id from alum.member m
   where m.org_id = p_org and m.id = alum.my_member(p_org)
     and not exists (select 1 from alum.member_sanction s where s.org_id = p_org and s.member_id = m.id and s.lifted_at is null and (s.until is null or s.until > now()))
$$;
create or replace function alum._sanctioned(p_org uuid, p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.member_sanction s where s.org_id = p_org and s.member_id = p_member and s.lifted_at is null and (s.until is null or s.until > now()))
$$;

-- ------------------------------------------------------------------ news, announcements, achievements
alter table alum.post
  add column if not exists kind          text not null default 'news',
  add column if not exists audience      text not null default 'all',
  add column if not exists chapter_id    bigint references alum.chapter(id) on delete set null,
  add column if not exists batch_year    smallint,
  add column if not exists programme     text,
  add column if not exists pinned        boolean not null default false,
  add column if not exists featured      boolean not null default false,
  add column if not exists scheduled_at  timestamptz,
  add column if not exists status        text not null default 'published',
  add column if not exists member_id     bigint references alum.member(id) on delete set null,
  add column if not exists proof_url     text,
  add column if not exists reject_reason text,
  add column if not exists decided_by    uuid,
  add column if not exists decided_at    timestamptz;
do $c$
begin
  alter table alum.post add constraint post_kind_ck check (kind in ('news', 'announcement', 'achievement', 'obituary_notice'));
exception when duplicate_object then null; end $c$;
do $c$ begin alter table alum.post add constraint post_aud_ck check (audience in ('all', 'chapter', 'batch', 'programme')); exception when duplicate_object then null; end $c$;
do $c$ begin alter table alum.post add constraint post_status_ck check (status in ('draft', 'pending', 'published', 'rejected', 'hidden')); exception when duplicate_object then null; end $c$;
do $c$ begin alter table alum.post add constraint post_proof_ck check (proof_url is null or proof_url ~ '^https://'); exception when duplicate_object then null; end $c$;
do $c$ begin alter table alum.post add constraint post_len_ck check (char_length(title) between 1 and 160 and char_length(body) <= 8000); exception when duplicate_object then null; end $c$;
do $c$
begin
  alter table alum.post add constraint post_aud_ref_ck check ((audience <> 'chapter' or chapter_id is not null) and (audience <> 'batch' or batch_year is not null)
                                                              and (audience <> 'programme' or programme is not null));
exception when duplicate_object then null; end $c$;
create index if not exists alum_post_feed on alum.post (org_id, status, pinned desc, created_at desc);

create or replace function alum._post_visible(p_org uuid, p_aud text, p_chapter bigint, p_batch integer, p_prog text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_aud
    when 'all' then alum.role(p_org) is not null
    else alum.is_office(p_org) or exists (
      select 1 from alum.member m where m.id = alum.my_member(p_org) and (
           (p_aud = 'chapter' and exists (select 1 from alum.chapter_member c where c.org_id = p_org and c.chapter_id = p_chapter and c.member_id = m.id))
        or (p_aud = 'batch' and m.batch_year = p_batch)
        or (p_aud = 'programme' and p_prog is not null and m.programme = p_prog))) end
$$;
create or replace function alum._post_edit(p_org uuid, p_aud text, p_chapter bigint, p_batch integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select alum.is_staff(p_org) and case p_aud
    when 'chapter' then alum.scope_ok(p_org, p_chapter, null)
    when 'batch' then alum.scope_ok(p_org, null, p_batch)
    else alum.has_role(p_org, 'office_admin') end
$$;
grant execute on function alum._post_visible(uuid, text, bigint, integer, text), alum._post_edit(uuid, text, bigint, integer) to authenticated;

drop policy if exists post_read on alum.post;
create policy post_read on alum.post for select to authenticated using (
  alum.is_office(org_id)
  or (status = 'published' and (scheduled_at is null or scheduled_at <= now()) and alum._post_visible(org_id, audience, chapter_id, batch_year, programme))
  or (member_id is not null and member_id = alum.my_member(org_id)));
drop policy if exists post_write on alum.post;
create policy post_write on alum.post for all to authenticated
  using (alum._post_edit(org_id, audience, chapter_id, batch_year)) with check (alum._post_edit(org_id, audience, chapter_id, batch_year));

-- A verified alumnus tells the office about a promotion, award or publication; it waits for approval.
create or replace function alum.achievement_submit(p_org uuid, p_title text, p_body text, p_proof text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum._me(p_org); v_id bigint;
begin
  if v_me is null then raise exception 'Only a verified alumnus can share an achievement'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 160 then raise exception 'Add a short title'; end if;
  if char_length(coalesce(p_body, '')) > 2000 then raise exception 'Keep the description under 2000 characters'; end if;
  if nullif(btrim(p_proof), '') is not null and (btrim(p_proof) !~ '^https://[^[:space:]]+$' or char_length(btrim(p_proof)) > 500) then raise exception 'The proof link must start with https://'; end if;
  if (select count(*) from alum.post x where x.org_id = p_org and x.member_id = v_me and x.kind = 'achievement' and x.created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can share five achievements a day'; end if;
  insert into alum.post (org_id, title, body, kind, status, member_id, proof_url)
  values (p_org, btrim(p_title), btrim(coalesce(p_body, '')), 'achievement', 'pending', v_me, nullif(btrim(p_proof), '')) returning id into v_id;
  return v_id;
end $$;

-- Office or moderator decision on a pending (or published) post.
create or replace function alum.post_moderate(p_org uuid, p_post bigint, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.post;
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can do this'; end if;
  select * into p from alum.post where org_id = p_org and id = p_post for update;
  if p.id is null then raise exception 'Post not found'; end if;
  if p_action not in ('approve', 'reject', 'hide', 'restore', 'feature', 'unfeature') then raise exception 'Unknown action'; end if;
  if p_action in ('reject', 'hide') and nullif(btrim(p_reason), '') is null then raise exception 'Give a reason'; end if;
  perform set_config('alum.mod', 'on', true);
  update alum.post set
    status = case p_action when 'approve' then 'published' when 'restore' then 'published' when 'reject' then 'rejected' when 'hide' then 'hidden' else status end,
    featured = case p_action when 'feature' then true when 'unfeature' then false else featured end,
    reject_reason = case when p_action in ('reject', 'hide') then left(btrim(p_reason), 300) else null end,
    decided_by = auth.uid(), decided_at = now()
   where id = p.id;
  if p.member_id is not null and p_action in ('approve', 'reject') then
    perform alum.notify(p_org, p.member_id, case p_action when 'approve' then 'achievement_approved' else 'achievement_rejected' end, p.id::text);
  end if;
end $$;

-- ------------------------------------------------------------------ notifications (the real alum.notify)
create table if not exists alum.notification (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null references alum.member(id) on delete cascade,
  kind       text not null check (char_length(kind) between 1 and 60),
  ref        text not null default '',
  title      text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create unique index if not exists alum_notification_dedup on alum.notification (member_id, kind, ref) where read_at is null;
create index if not exists alum_notification_member on alum.notification (member_id, created_at desc);
alter table alum.notification enable row level security;
drop policy if exists notification_own on alum.notification;
create policy notification_own on alum.notification for select to authenticated using (member_id = alum.my_member(org_id));
revoke all on alum.notification from public, anon, authenticated;
grant select on alum.notification to authenticated;
grant all on alum.notification to service_role;

create or replace function alum._notify(p_org uuid, p_member bigint, p_kind text, p_ref text, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_member is null or p_kind is null then return; end if;
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select p_org, m.id, left(p_kind, 60), left(coalesce(p_ref, ''), 80), left(coalesce(p_title, initcap(replace(p_kind, '_', ' '))), 200)
    from alum.member m where m.org_id = p_org and m.id = p_member and m.status = 'verified'
  on conflict (member_id, kind, ref) where read_at is null do nothing;
end $$;

-- Same signature as the stub package A froze; every package calls this one.
create or replace function alum.notify(p_org uuid, p_member bigint, p_kind text, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform alum._notify(p_org, p_member, p_kind, p_ref, case p_kind
    when 'message' then 'New message' when 'survey' then 'A new survey is open' when 'newsletter' then 'New newsletter'
    when 'achievement_approved' then 'Your achievement was published' when 'achievement_rejected' then 'Your achievement was not published'
    when 'mentor_paired' then 'You have a mentoring pair' else null end);
end $$;
revoke all on function alum.notify(uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function alum.notify(uuid, bigint, text, text) to service_role;
revoke all on function alum._notify(uuid, bigint, text, text, text) from public, anon, authenticated;

create or replace function alum.notification_read(p_org uuid, p_id bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_n integer;
begin
  if v_me is null then return 0; end if;
  update alum.notification set read_at = now() where org_id = p_org and member_id = v_me and read_at is null and (p_id is null or id = p_id);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function alum.notification_count(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from alum.notification n where n.org_id = p_org and n.member_id = alum.my_member(p_org) and n.read_at is null
$$;

-- An announcement published now reaches the notification bell of its audience (set-based).
create or replace function alum._post_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'announcement' and new.status = 'published' and new.scheduled_at is null
     and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    insert into alum.notification (org_id, member_id, kind, ref, title)
    select new.org_id, m.id, 'announcement', new.id::text, left(new.title, 200)
      from alum.member m
     where m.org_id = new.org_id and m.status = 'verified' and m.merged_into is null
       and (new.audience = 'all'
         or (new.audience = 'batch' and m.batch_year = new.batch_year)
         or (new.audience = 'programme' and m.programme = new.programme)
         or (new.audience = 'chapter' and exists (select 1 from alum.chapter_member c where c.chapter_id = new.chapter_id and c.member_id = m.id)))
    on conflict (member_id, kind, ref) where read_at is null do nothing;
  end if;
  return null;
end $$;
drop trigger if exists post_notify on alum.post;
create trigger post_notify after insert or update of status on alum.post for each row execute function alum._post_notify();

-- ------------------------------------------------------------------ consent helper (communications etc.; latest answer wins)
create or replace function alum._consented(p_org uuid, p_member bigint, p_purpose text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.granted from alum.consent c where c.org_id = p_org and c.member_id = p_member and c.purpose = p_purpose order by c.at desc, c.id desc limit 1), false)
$$;

-- ------------------------------------------------------------------ newsletter archive + outbox (sending is OFF)
create table if not exists alum.newsletter (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  subject      text not null check (char_length(btrim(subject)) between 1 and 160),
  intro        text check (intro is null or char_length(intro) <= 2000),
  items        jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 60),
  status       text not null default 'draft' check (status in ('draft', 'published')),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists alum_newsletter_org on alum.newsletter (org_id, created_at desc);
create table if not exists alum.outbox (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  newsletter_id bigint references alum.newsletter(id) on delete cascade,
  member_id     bigint not null references alum.member(id) on delete cascade,
  subject       text not null,
  status        text not null default 'queued' check (status in ('queued', 'sent', 'skipped')),
  created_at    timestamptz not null default now()
);
create index if not exists alum_outbox_q on alum.outbox (org_id, status, created_at);
alter table alum.newsletter enable row level security;
alter table alum.outbox enable row level security;
drop policy if exists newsletter_read on alum.newsletter;
create policy newsletter_read on alum.newsletter for select to authenticated using (alum.is_office(org_id) or (status = 'published' and alum.role(org_id) is not null));
drop policy if exists outbox_read on alum.outbox;
create policy outbox_read on alum.outbox for select to authenticated using (alum.has_role(org_id, 'office_admin'));
revoke all on alum.newsletter, alum.outbox from public, anon, authenticated;
grant select on alum.newsletter, alum.outbox to authenticated;
grant all on alum.newsletter, alum.outbox to service_role;

-- What happened lately, for the office to pick from.
create or replace function alum.newsletter_build(p_org uuid, p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can build a newsletter'; end if;
  return jsonb_build_object(
    'posts', coalesce((select jsonb_agg(jsonb_build_object('kind', 'post', 'id', p.id, 'title', p.title, 'line', left(regexp_replace(p.body, '\s+', ' ', 'g'), 160)) order by p.created_at desc)
                         from (select * from alum.post x where x.org_id = p_org and x.status = 'published' and x.audience = 'all' and x.kind in ('news', 'announcement', 'achievement')
                                  and x.created_at >= v_since order by x.created_at desc limit 20) p), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', 'event', 'id', e.id, 'title', e.title, 'line', to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || coalesce(', ' || e.venue, '')) order by e.starts_at)
                          from (select * from alum.event x where x.org_id = p_org and x.status = 'published' and x.visibility <> 'chapter' and x.starts_at >= now() and x.starts_at < now() + interval '60 days'
                                   order by x.starts_at limit 15) e), '[]'),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('kind', 'job', 'id', j.id, 'title', j.title, 'line', j.company || coalesce(', ' || j.location, '')) order by j.created_at desc)
                        from (select * from alum.job x where x.org_id = p_org and x.status = 'open' and x.moderation = 'approved' and x.created_at >= v_since order by x.created_at desc limit 15) j), '[]'));
end $$;

create or replace function alum.newsletter_save(p_org uuid, p_id bigint, p_subject text, p_intro text, p_items jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit a newsletter'; end if;
  if p_id is null then
    insert into alum.newsletter (org_id, subject, intro, items) values (p_org, btrim(p_subject), nullif(btrim(p_intro), ''), coalesce(p_items, '[]')) returning id into v_id;
  else
    update alum.newsletter set subject = btrim(p_subject), intro = nullif(btrim(p_intro), ''), items = coalesce(p_items, items)
     where org_id = p_org and id = p_id and status = 'draft' returning id into v_id;
    if v_id is null then raise exception 'Only a draft can be edited'; end if;
  end if;
  return v_id;
end $$;

-- Publishing puts it in the archive and the bell of every verified alumnus; mail is queued only for those who agreed to communications.
create or replace function alum.newsletter_publish(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n alum.newsletter; v_bell int; v_mail int;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can publish a newsletter'; end if;
  update alum.newsletter set status = 'published', published_at = now() where org_id = p_org and id = p_id and status = 'draft' returning * into n;
  if n.id is null then raise exception 'Only a draft can be published'; end if;
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select p_org, m.id, 'newsletter', n.id::text, left(n.subject, 200) from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null
  on conflict (member_id, kind, ref) where read_at is null do nothing;
  get diagnostics v_bell = row_count;
  insert into alum.outbox (org_id, newsletter_id, member_id, subject)
  select p_org, n.id, m.id, n.subject from alum.member m
   where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.email is not null and alum._consented(p_org, m.id, 'communications');
  get diagnostics v_mail = row_count;
  return jsonb_build_object('bell', v_bell, 'queued_mail', v_mail);
end $$;

-- ------------------------------------------------------------------ messaging
create table if not exists alum.chat_pref (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  member_id   bigint not null references alum.member(id) on delete cascade,
  messages_on boolean not null default true,
  primary key (org_id, member_id)
);
create table if not exists alum.chat_thread (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('direct', 'chapter', 'pair')),
  chapter_id bigint references alum.chapter(id) on delete cascade,
  pair_id    bigint references alum.mentor_pair(id) on delete cascade,
  key        text not null,
  created_at timestamptz not null default now(),
  unique (org_id, key)
);
create table if not exists alum.chat_participant (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  thread_id    bigint not null references alum.chat_thread(id) on delete cascade,
  member_id    bigint not null references alum.member(id) on delete cascade,
  last_read_id bigint not null default 0,
  joined_at    timestamptz not null default now(),
  primary key (thread_id, member_id)
);
create index if not exists alum_chat_participant_member on alum.chat_participant (member_id);
create table if not exists alum.chat_message (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  thread_id  bigint not null references alum.chat_thread(id) on delete cascade,
  sender_id  bigint not null references alum.member(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  hidden     boolean not null default false
);
create index if not exists alum_chat_message_thread on alum.chat_message (thread_id, id);
create index if not exists alum_chat_message_sender on alum.chat_message (sender_id, created_at);
create table if not exists alum.chat_block (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  blocker_id bigint not null references alum.member(id) on delete cascade,
  blocked_id bigint not null references alum.member(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
create table if not exists alum.chat_report (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  message_id  bigint not null references alum.chat_message(id) on delete cascade,
  reporter_id bigint not null references alum.member(id) on delete cascade,
  reason      text not null check (char_length(btrim(reason)) between 1 and 300),
  status      text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  handled_by  uuid,
  handled_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (message_id, reporter_id)
);
create index if not exists alum_chat_report_open on alum.chat_report (org_id, status);
alter table alum.chat_pref enable row level security; alter table alum.chat_thread enable row level security; alter table alum.chat_participant enable row level security;
alter table alum.chat_message enable row level security; alter table alum.chat_block enable row level security; alter table alum.chat_report enable row level security;
revoke all on alum.chat_pref, alum.chat_thread, alum.chat_participant, alum.chat_message, alum.chat_block, alum.chat_report from public, anon, authenticated;
grant all on alum.chat_pref, alum.chat_thread, alum.chat_participant, alum.chat_message, alum.chat_block, alum.chat_report to service_role;
-- the content of private messages never goes into the audit trail
drop trigger if exists audit_change on alum.chat_message;
drop trigger if exists audit_change on alum.chat_report;

alter table alum.member_sanction enable row level security;
drop policy if exists sanction_read on alum.member_sanction;
create policy sanction_read on alum.member_sanction for select to authenticated using (alum.has_role(org_id, 'moderator'));
revoke all on alum.member_sanction from public, anon, authenticated;
grant select on alum.member_sanction to authenticated;
grant all on alum.member_sanction to service_role;

create or replace function alum._chat_block(p_org uuid, p_a bigint, p_b bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.chat_block b where b.org_id = p_org and ((b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)))
$$;

-- One conversation with one other verified alumnus. Both must be verified alumni, neither has blocked the other, the other accepts messages.
create or replace function alum.chat_start(p_org uuid, p_with bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum._me(p_org); v_id bigint; v_key text;
begin
  if v_me is null then raise exception 'Only a verified alumnus can send messages'; end if;
  if p_with is null or p_with = v_me then raise exception 'Choose another alumnus'; end if;
  if not exists (select 1 from alum.member m where m.org_id = p_org and m.id = p_with and m.status = 'verified' and m.kind = 'alumnus' and m.merged_into is null)
     or not exists (select 1 from alum.member m where m.id = v_me and m.kind = 'alumnus') then raise exception 'Messages are between verified alumni'; end if;
  if alum._chat_block(p_org, v_me, p_with) then raise exception 'You cannot message this person'; end if;
  if not coalesce((select messages_on from alum.chat_pref where org_id = p_org and member_id = p_with), true) then raise exception 'This person is not taking messages'; end if;
  v_key := 'd:' || least(v_me, p_with) || ':' || greatest(v_me, p_with);
  select id into v_id from alum.chat_thread where org_id = p_org and key = v_key;
  if v_id is null then
    if (select count(*) from alum.chat_participant cp join alum.chat_thread t on t.id = cp.thread_id
         where cp.member_id = v_me and t.kind = 'direct' and cp.joined_at > now() - interval '1 day') >= 10 then raise exception 'You can start ten new conversations a day'; end if;
    perform set_config('alum.quiet', 'on', true);
    insert into alum.chat_thread (org_id, kind, key) values (p_org, 'direct', v_key) returning id into v_id;
    insert into alum.chat_participant (org_id, thread_id, member_id) values (p_org, v_id, v_me), (p_org, v_id, p_with);
    perform set_config('alum.quiet', '', true);
  end if;
  return v_id;
end $$;

create or replace function alum.chat_open_chapter(p_org uuid, p_chapter bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum._me(p_org); v_id bigint; v_key text := 'c:' || p_chapter;
begin
  if v_me is null then raise exception 'Only a verified alumnus can send messages'; end if;
  if not exists (select 1 from alum.chapter_member c join alum.chapter ch on ch.id = c.chapter_id and ch.status = 'active'
                  where c.org_id = p_org and c.chapter_id = p_chapter and c.member_id = v_me) then raise exception 'Join the chapter first'; end if;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.chat_thread (org_id, kind, chapter_id, key) values (p_org, 'chapter', p_chapter, v_key) on conflict (org_id, key) do nothing;
  select id into v_id from alum.chat_thread where org_id = p_org and key = v_key;
  insert into alum.chat_participant (org_id, thread_id, member_id) values (p_org, v_id, v_me) on conflict do nothing;
  perform set_config('alum.quiet', '', true);
  return v_id;
end $$;

create or replace function alum.chat_open_pair(p_org uuid, p_pair bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum._me(p_org); v_id bigint; v_key text := 'p:' || p_pair; pr alum.mentor_pair;
begin
  if v_me is null then raise exception 'Only a verified alumnus can send messages'; end if;
  select * into pr from alum.mentor_pair where org_id = p_org and id = p_pair and status = 'active' and v_me in (mentor_id, mentee_id);
  if pr.id is null then raise exception 'Mentoring pair not found'; end if;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.chat_thread (org_id, kind, pair_id, key) values (p_org, 'pair', p_pair, v_key) on conflict (org_id, key) do nothing;
  select id into v_id from alum.chat_thread where org_id = p_org and key = v_key;
  insert into alum.chat_participant (org_id, thread_id, member_id) values (p_org, v_id, pr.mentor_id), (p_org, v_id, pr.mentee_id) on conflict do nothing;
  perform set_config('alum.quiet', '', true);
  return v_id;
end $$;

-- May the caller use this thread right now? (participant, and still in the chapter or pair)
create or replace function alum._chat_member(p_org uuid, p_thread bigint, p_me bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.chat_participant cp join alum.chat_thread t on t.id = cp.thread_id
                  where cp.thread_id = p_thread and cp.member_id = p_me and t.org_id = p_org
                    and (t.kind = 'direct'
                      or (t.kind = 'chapter' and exists (select 1 from alum.chapter_member c where c.chapter_id = t.chapter_id and c.member_id = p_me))
                      or (t.kind = 'pair' and exists (select 1 from alum.mentor_pair x where x.id = t.pair_id and x.status = 'active'))))
$$;

create or replace function alum.chat_send(p_org uuid, p_thread bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum._me(p_org); v_id bigint; v_body text := btrim(coalesce(p_body, '')); t alum.chat_thread; v_other bigint; v_new boolean; v_cap int;
begin
  if v_me is null then raise exception 'Only a verified alumnus who is not muted can send messages'; end if;
  if char_length(v_body) not between 1 and 2000 then raise exception 'A message is 1 to 2000 characters'; end if;
  if not alum._chat_member(p_org, p_thread, v_me) then raise exception 'Conversation not found'; end if;
  select * into t from alum.chat_thread where id = p_thread;
  if t.kind = 'direct' then
    select cp.member_id into v_other from alum.chat_participant cp where cp.thread_id = p_thread and cp.member_id <> v_me;
    if alum._chat_block(p_org, v_me, v_other) then raise exception 'You cannot message this person'; end if;
    if not coalesce((select messages_on from alum.chat_pref where org_id = p_org and member_id = v_other), true) then raise exception 'This person is not taking messages'; end if;
  end if;
  select m.created_at > now() - interval '30 days' into v_new from alum.member m where m.id = v_me;
  v_cap := case when v_new then 20 else 300 end;
  if (select count(*) from alum.chat_message x where x.sender_id = v_me and x.created_at > now() - interval '1 day') >= v_cap then
    raise exception 'You have reached today''s message limit (%)', v_cap; end if;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.chat_message (org_id, thread_id, sender_id, body) values (p_org, p_thread, v_me, v_body) returning id into v_id;
  update alum.chat_participant set last_read_id = v_id where thread_id = p_thread and member_id = v_me;
  perform set_config('alum.quiet', '', true);
  if v_other is not null then perform alum.notify(p_org, v_other, 'message', p_thread::text); end if;
  return v_id;
end $$;

-- My conversations: other person or chapter name, last message, unread count.
create or replace function alum.chat_threads(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x.last_at desc nulls last) from (
    select t.id, t.kind,
           case t.kind when 'chapter' then (select c.name from alum.chapter c where c.id = t.chapter_id)
                       else (select m.full_name from alum.chat_participant o join alum.member m on m.id = o.member_id where o.thread_id = t.id and o.member_id <> v_me limit 1) end as title,
           (select o.member_id from alum.chat_participant o where o.thread_id = t.id and o.member_id <> v_me and t.kind <> 'chapter' limit 1) as other_id,
           (select left(l.body, 80) from alum.chat_message l where l.thread_id = t.id and not l.hidden order by l.id desc limit 1) as last_body,
           (select l.created_at from alum.chat_message l where l.thread_id = t.id and not l.hidden order by l.id desc limit 1) as last_at,
           (select count(*) from alum.chat_message u where u.thread_id = t.id and u.id > cp.last_read_id and u.sender_id <> v_me and not u.hidden) as unread
      from alum.chat_participant cp join alum.chat_thread t on t.id = cp.thread_id
     where cp.member_id = v_me and t.org_id = p_org and alum._chat_member(p_org, t.id, v_me)) x), '[]'::jsonb);
end $$;

-- Messages after an id (polling). Reading marks the thread read.
create or replace function alum.chat_messages(p_org uuid, p_thread bigint, p_after bigint default 0, p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_rows jsonb; v_max bigint;
begin
  if v_me is null or not alum._chat_member(p_org, p_thread, v_me) then raise exception 'Conversation not found'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'mine', x.sender_id = v_me, 'sender', x.name, 'sender_id', x.sender_id, 'body', x.body, 'at', x.created_at) order by x.id), '[]'::jsonb), max(x.id)
    into v_rows, v_max
    from (select c.id, c.sender_id, c.body, c.created_at, m.full_name as name from alum.chat_message c join alum.member m on m.id = c.sender_id
           where c.thread_id = p_thread and c.id > coalesce(p_after, 0) and not c.hidden
             and not exists (select 1 from alum.chat_block b where b.blocker_id = v_me and b.blocked_id = c.sender_id)
           order by c.id desc limit least(greatest(coalesce(p_limit, 100), 1), 200)) x;
  if v_max is not null then
    perform set_config('alum.quiet', 'on', true);
    update alum.chat_participant set last_read_id = greatest(last_read_id, v_max) where thread_id = p_thread and member_id = v_me;
    perform set_config('alum.quiet', '', true);
  end if;
  return v_rows;
end $$;

create or replace function alum.chat_unread(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(count(*), 0)::int from alum.chat_participant cp join alum.chat_message u on u.thread_id = cp.thread_id and u.id > cp.last_read_id and u.sender_id <> cp.member_id and not u.hidden
   where cp.org_id = p_org and cp.member_id = alum.my_member(p_org)
$$;

create or replace function alum.chat_pref_set(p_org uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then raise exception 'Only a verified alumnus can change this'; end if;
  insert into alum.chat_pref (org_id, member_id, messages_on) values (p_org, v_me, coalesce(p_on, true))
  on conflict (org_id, member_id) do update set messages_on = excluded.messages_on;
end $$;
create or replace function alum.chat_pref_get(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select messages_on from alum.chat_pref where org_id = p_org and member_id = alum.my_member(p_org)), true)
$$;

create or replace function alum.chat_block_set(p_org uuid, p_member bigint, p_block boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null or p_member is null or p_member = v_me then raise exception 'Choose another person'; end if;
  if coalesce(p_block, true) then
    insert into alum.chat_block (org_id, blocker_id, blocked_id) select p_org, v_me, m.id from alum.member m where m.org_id = p_org and m.id = p_member on conflict do nothing;
  else
    delete from alum.chat_block where blocker_id = v_me and blocked_id = p_member;
  end if;
end $$;
create or replace function alum.chat_blocked(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.full_name) order by m.full_name), '[]'::jsonb)
    from alum.chat_block b join alum.member m on m.id = b.blocked_id where b.org_id = p_org and b.blocker_id = alum.my_member(p_org)
$$;

create or replace function alum.chat_report(p_org uuid, p_message bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); c alum.chat_message;
begin
  if v_me is null then raise exception 'Only a verified alumnus can report'; end if;
  select * into c from alum.chat_message where org_id = p_org and id = p_message;
  if c.id is null or not alum._chat_member(p_org, c.thread_id, v_me) or c.sender_id = v_me then raise exception 'Message not found'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Say what is wrong'; end if;
  insert into alum.chat_report (org_id, message_id, reporter_id, reason) values (p_org, p_message, v_me, left(btrim(p_reason), 300)) on conflict do nothing;
end $$;

-- Moderators read ONLY the reported message (never the thread); every look is logged.
create or replace function alum.chat_reports(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can see reports'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'at', r.created_at, 'message_id', c.id, 'body', c.body, 'hidden', c.hidden,
           'sender_id', c.sender_id, 'sender', s.full_name, 'reporter', rp.full_name) order by r.id), '[]'::jsonb) into v_rows
    from alum.chat_report r join alum.chat_message c on c.id = r.message_id join alum.member s on s.id = c.sender_id join alum.member rp on rp.id = r.reporter_id
   where r.org_id = p_org and r.status = 'open';
  perform alum.log_access(p_org, 'view', 'chat_report:list', 'Reported chat messages');
  return v_rows;
end $$;

create or replace function alum.chat_report_action(p_org uuid, p_report bigint, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r alum.chat_report; c alum.chat_message;
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can do this'; end if;
  select * into r from alum.chat_report where org_id = p_org and id = p_report for update;
  if r.id is null or r.status <> 'open' then raise exception 'Report not found or already handled'; end if;
  select * into c from alum.chat_message where id = r.message_id;
  if p_action not in ('dismiss', 'hide', 'mute', 'suspend') then raise exception 'Unknown action'; end if;
  perform set_config('alum.quiet', 'on', true);
  if p_action in ('hide', 'mute', 'suspend') then update alum.chat_message set hidden = true where id = c.id; end if;
  if p_action in ('mute', 'suspend') then
    insert into alum.member_sanction (org_id, member_id, kind, reason, until)
    values (p_org, c.sender_id, p_action, coalesce(nullif(btrim(p_reason), ''), 'Reported message'), case when p_action = 'mute' then now() + interval '7 days' end);
  end if;
  update alum.chat_report set status = case p_action when 'dismiss' then 'dismissed' else 'actioned' end, handled_by = auth.uid(), handled_at = now()
   where message_id = r.message_id and status = 'open';
  perform set_config('alum.quiet', '', true);
  perform alum._log(p_org, 'change', 'chat_report_' || p_action, 'chat_report', p_report::text, 'Reported message handled', null, null, null, jsonb_build_object('sender_id', c.sender_id));
end $$;

-- ------------------------------------------------------------------ sanctions (office / moderator)
create or replace function alum.sanction_set(p_org uuid, p_member bigint, p_kind text, p_reason text, p_days integer default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can do this'; end if;
  if p_kind not in ('mute', 'suspend') then raise exception 'Choose mute or suspend'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Give a reason'; end if;
  if not exists (select 1 from alum.member m where m.org_id = p_org and m.id = p_member) then raise exception 'Member not found'; end if;
  insert into alum.member_sanction (org_id, member_id, kind, reason, until)
  values (p_org, p_member, p_kind, left(btrim(p_reason), 300), case when p_days is not null and p_days > 0 then now() + make_interval(days => least(p_days, 3650)) end) returning id into v_id;
  return v_id;
end $$;
create or replace function alum.sanction_lift(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can do this'; end if;
  update alum.member_sanction set lifted_at = now(), lifted_by = auth.uid() where org_id = p_org and id = p_id and lifted_at is null;
  if not found then raise exception 'Not found or already lifted'; end if;
end $$;

-- ------------------------------------------------------------------ surveys
create table if not exists alum.survey (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 160),
  kind        text not null default 'custom' check (kind in ('feedback', 'tracer', 'naac', 'custom')),
  description text check (description is null or char_length(description) <= 2000),
  audience    text not null default 'all' check (audience in ('all', 'batch', 'chapter')),
  batch_year  smallint,
  chapter_id  bigint references alum.chapter(id) on delete set null,
  anonymous   boolean not null default false,
  opens_at    timestamptz,
  closes_at   timestamptz,
  status      text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check ((audience <> 'batch' or batch_year is not null) and (audience <> 'chapter' or chapter_id is not null)),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index if not exists alum_survey_org on alum.survey (org_id, status);
create table if not exists alum.survey_question (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  survey_id bigint not null references alum.survey(id) on delete cascade,
  pos       integer not null default 0,
  type      text not null check (type in ('scale', 'choice', 'multi', 'text', 'number')),
  text      text not null check (char_length(btrim(text)) between 1 and 300),
  options   jsonb check (options is null or (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 20)),
  required  boolean not null default true
);
create index if not exists alum_survey_question_s on alum.survey_question (survey_id, pos);
-- who answered (never the answers)
create table if not exists alum.survey_done (
  survey_id bigint not null references alum.survey(id) on delete cascade,
  member_id bigint not null references alum.member(id) on delete cascade,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  at        timestamptz not null default now(),
  primary key (survey_id, member_id)
);
-- what was answered (member_id stays null for an anonymous survey)
create table if not exists alum.survey_response (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid not null references core.organisation(id) on delete cascade,
  survey_id bigint not null references alum.survey(id) on delete cascade,
  member_id bigint references alum.member(id) on delete set null,
  answers   jsonb not null check (jsonb_typeof(answers) = 'object')
);
create index if not exists alum_survey_response_s on alum.survey_response (survey_id);
alter table alum.survey enable row level security; alter table alum.survey_question enable row level security;
alter table alum.survey_done enable row level security; alter table alum.survey_response enable row level security;
drop policy if exists survey_read on alum.survey; create policy survey_read on alum.survey for select to authenticated using (alum.is_office(org_id));
drop policy if exists survey_q_read on alum.survey_question; create policy survey_q_read on alum.survey_question for select to authenticated using (alum.is_office(org_id));
drop policy if exists survey_done_read on alum.survey_done; create policy survey_done_read on alum.survey_done for select to authenticated using (member_id = alum.my_member(org_id));
revoke all on alum.survey, alum.survey_question, alum.survey_done, alum.survey_response from public, anon, authenticated;
grant select on alum.survey, alum.survey_question, alum.survey_done to authenticated;
grant all on alum.survey, alum.survey_question, alum.survey_done, alum.survey_response to service_role;
drop trigger if exists audit_change on alum.survey_response;

create or replace function alum._survey_live(s alum.survey) returns boolean
language sql stable set search_path = '' as $$
  select s.status = 'open' and (s.opens_at is null or s.opens_at <= now()) and (s.closes_at is null or s.closes_at > now())
$$;
create or replace function alum._survey_aud(s alum.survey, p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.member m where m.id = p_member and m.org_id = s.org_id and m.status = 'verified' and m.merged_into is null and (
       s.audience = 'all' or (s.audience = 'batch' and m.batch_year = s.batch_year)
       or (s.audience = 'chapter' and exists (select 1 from alum.chapter_member c where c.chapter_id = s.chapter_id and c.member_id = m.id))))
$$;

create or replace function alum.survey_save(p_org uuid, p_id bigint, p_title text, p_kind text, p_desc text, p_audience text, p_batch integer, p_chapter bigint,
                                            p_anonymous boolean, p_opens timestamptz, p_closes timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; s alum.survey;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit surveys'; end if;
  if p_id is null then
    insert into alum.survey (org_id, title, kind, description, audience, batch_year, chapter_id, anonymous, opens_at, closes_at)
    values (p_org, btrim(p_title), coalesce(p_kind, 'custom'), nullif(btrim(p_desc), ''), coalesce(p_audience, 'all'), p_batch, p_chapter, coalesce(p_anonymous, false), p_opens, p_closes) returning id into v_id;
  else
    select * into s from alum.survey where org_id = p_org and id = p_id for update;
    if s.id is null then raise exception 'Survey not found'; end if;
    if exists (select 1 from alum.survey_done d where d.survey_id = p_id) then
      update alum.survey set title = btrim(p_title), description = nullif(btrim(p_desc), ''), opens_at = p_opens, closes_at = p_closes where id = p_id;   -- answers exist: only wording and dates
    else
      update alum.survey set title = btrim(p_title), kind = coalesce(p_kind, kind), description = nullif(btrim(p_desc), ''), audience = coalesce(p_audience, audience),
        batch_year = p_batch, chapter_id = p_chapter, anonymous = coalesce(p_anonymous, anonymous), opens_at = p_opens, closes_at = p_closes where id = p_id;
    end if;
    v_id := p_id;
  end if;
  return v_id;
end $$;

create or replace function alum.survey_question_save(p_org uuid, p_survey bigint, p_id bigint, p_pos integer, p_type text, p_text text, p_options jsonb, p_required boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit surveys'; end if;
  if not exists (select 1 from alum.survey where org_id = p_org and id = p_survey) then raise exception 'Survey not found'; end if;
  if exists (select 1 from alum.survey_done d where d.survey_id = p_survey) then raise exception 'People have answered; questions can no longer change. Make a copy instead.'; end if;
  if p_type in ('choice', 'multi') and (p_options is null or jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) < 2) then raise exception 'Give at least two choices'; end if;
  if p_id is null then
    insert into alum.survey_question (org_id, survey_id, pos, type, text, options, required)
    values (p_org, p_survey, coalesce(p_pos, (select coalesce(max(pos), 0) + 1 from alum.survey_question where survey_id = p_survey)), p_type, btrim(p_text),
            case when p_type = 'scale' then coalesce(p_options, '["1","2","3","4","5"]'::jsonb) when p_type in ('choice', 'multi') then p_options end, coalesce(p_required, true)) returning id into v_id;
  else
    update alum.survey_question set pos = coalesce(p_pos, pos), type = p_type, text = btrim(p_text), options = case when p_type = 'scale' then coalesce(p_options, '["1","2","3","4","5"]'::jsonb) when p_type in ('choice', 'multi') then p_options end,
           required = coalesce(p_required, required) where org_id = p_org and survey_id = p_survey and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Question not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function alum.survey_question_delete(p_org uuid, p_survey bigint, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit surveys'; end if;
  if exists (select 1 from alum.survey_done d where d.survey_id = p_survey) then raise exception 'People have answered; questions can no longer change'; end if;
  delete from alum.survey_question where org_id = p_org and survey_id = p_survey and id = p_id;
end $$;

create or replace function alum.survey_publish(p_org uuid, p_id bigint, p_close boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare s alum.survey;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can open a survey'; end if;
  select * into s from alum.survey where org_id = p_org and id = p_id for update;
  if s.id is null then raise exception 'Survey not found'; end if;
  if coalesce(p_close, false) then update alum.survey set status = 'closed' where id = p_id; return; end if;
  if not exists (select 1 from alum.survey_question q where q.survey_id = p_id) then raise exception 'Add at least one question first'; end if;
  update alum.survey set status = 'open', opens_at = coalesce(opens_at, now()) where id = p_id;
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select p_org, m.id, 'survey', p_id::text, left('Survey: ' || s.title, 200) from alum.member m
   where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and alum._survey_aud(s, m.id)
  on conflict (member_id, kind, ref) where read_at is null do nothing;
end $$;

-- Ready-made forms. Wording is a template: the office confirms it against the current format of its accreditation body or ranking.
create or replace function alum.survey_from_template(p_org uuid, p_template text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_scale jsonb := '["1","2","3","4","5"]'::jsonb;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can add surveys'; end if;
  if p_template = 'naac_feedback' then
    insert into alum.survey (org_id, title, kind, description, anonymous)
    values (p_org, 'Alumni feedback', 'naac', 'Template: confirm the wording against the current accreditation format before use. Rate each statement from 1 (poor) to 5 (excellent).', false) returning id into v_id;
    insert into alum.survey_question (org_id, survey_id, pos, type, text, options, required) values
      (p_org, v_id, 1, 'scale', 'The curriculum prepared me for my career or further studies', v_scale, true),
      (p_org, v_id, 2, 'scale', 'The quality of teaching and mentoring', v_scale, true),
      (p_org, v_id, 3, 'scale', 'Library, laboratories and other facilities', v_scale, true),
      (p_org, v_id, 4, 'scale', 'Career guidance and placement support', v_scale, true),
      (p_org, v_id, 5, 'scale', 'Opportunities for projects, internships and extra-curricular activity', v_scale, true),
      (p_org, v_id, 6, 'text', 'What should the institution do better?', null, false),
      (p_org, v_id, 7, 'text', 'What did the institution do best for you?', null, false),
      (p_org, v_id, 8, 'choice', 'Would you recommend the institution to others?', '["Yes","Maybe","No"]'::jsonb, true);
  elsif p_template = 'tracer' then
    insert into alum.survey (org_id, title, kind, description, anonymous)
    values (p_org, 'Career tracer', 'tracer', 'Template: where are our graduates now. Salary is optional.', false) returning id into v_id;
    insert into alum.survey_question (org_id, survey_id, pos, type, text, options, required) values
      (p_org, v_id, 1, 'choice', 'What are you doing now?', '["Employed","Self-employed or running a business","Higher studies","Preparing for competitive exams","Not working","Other"]'::jsonb, true),
      (p_org, v_id, 2, 'text', 'Employer or institution (if any)', null, false),
      (p_org, v_id, 3, 'choice', 'Annual earnings band (optional)', '["Prefer not to say","Below 3 lakh","3 to 6 lakh","6 to 12 lakh","12 to 25 lakh","Above 25 lakh"]'::jsonb, false),
      (p_org, v_id, 4, 'scale', 'How well did your studies relate to your work or further studies?', v_scale, false),
      (p_org, v_id, 5, 'number', 'Months it took to find your first job or admission', null, false);
  else raise exception 'Unknown template';
  end if;
  return v_id;
end $$;

-- The surveys open to me (not yet answered first).
create or replace function alum.my_surveys(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'kind', s.kind, 'anonymous', s.anonymous, 'closes_at', s.closes_at,
            'done', exists (select 1 from alum.survey_done d where d.survey_id = s.id and d.member_id = v_me)) order by s.created_at desc)
      from alum.survey s where s.org_id = p_org and alum._survey_live(s) and alum._survey_aud(s, v_me)), '[]'::jsonb);
end $$;

create or replace function alum.survey_get(p_org uuid, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); s alum.survey;
begin
  select * into s from alum.survey where org_id = p_org and id = p_id;
  if s.id is null then return null; end if;
  if not (alum.is_office(p_org) or (v_me is not null and alum._survey_live(s) and alum._survey_aud(s, v_me))) then return null; end if;
  return jsonb_build_object('id', s.id, 'title', s.title, 'kind', s.kind, 'description', s.description, 'anonymous', s.anonymous, 'status', s.status,
    'live', alum._survey_live(s), 'done', v_me is not null and exists (select 1 from alum.survey_done d where d.survey_id = s.id and d.member_id = v_me),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'text', q.text, 'options', q.options, 'required', q.required) order by q.pos, q.id)
                             from alum.survey_question q where q.survey_id = s.id), '[]'::jsonb));
end $$;

create or replace function alum.survey_respond(p_org uuid, p_id bigint, p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); s alum.survey; q record; v jsonb; v_clean jsonb := '{}'::jsonb; v_t text; e jsonb;
begin
  if v_me is null then raise exception 'Only a verified alumnus can answer'; end if;
  select * into s from alum.survey where org_id = p_org and id = p_id;
  if s.id is null or not alum._survey_live(s) or not alum._survey_aud(s, v_me) then raise exception 'This survey is not open to you'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'Send your answers'; end if;
  if exists (select 1 from alum.survey_done d where d.survey_id = p_id and d.member_id = v_me) then raise exception 'You have already answered this survey'; end if;
  for q in select * from alum.survey_question where survey_id = p_id order by pos, id loop
    v := p_answers -> q.id::text;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
      if q.required then raise exception 'Please answer: %', left(q.text, 80); end if;
      continue;
    end if;
    if q.type = 'scale' then
      v_t := trim(both '"' from v::text);
      if v_t !~ '^[0-9]{1,2}$' or not (q.options ? v_t) then raise exception 'Choose a rating for: %', left(q.text, 80); end if;
      v := to_jsonb(v_t::int);
    elsif q.type = 'choice' then
      if jsonb_typeof(v) <> 'string' or not (q.options @> jsonb_build_array(v)) then raise exception 'Choose one of the options for: %', left(q.text, 80); end if;
    elsif q.type = 'multi' then
      if jsonb_typeof(v) <> 'array' then raise exception 'Choose from the options for: %', left(q.text, 80); end if;
      for e in select * from jsonb_array_elements(v) loop
        if not (q.options @> jsonb_build_array(e)) then raise exception 'Choose from the options for: %', left(q.text, 80); end if;
      end loop;
    elsif q.type = 'text' then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 2000 then raise exception 'Keep the answer under 2000 characters: %', left(q.text, 80); end if;
    elsif q.type = 'number' then
      v_t := trim(both '"' from v::text);
      if v_t !~ '^-?[0-9]{1,9}(\.[0-9]{1,4})?$' then raise exception 'Enter a number for: %', left(q.text, 80); end if;
      v := to_jsonb(v_t::numeric);
    end if;
    v_clean := v_clean || jsonb_build_object(q.id::text, v);
  end loop;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.survey_done (survey_id, member_id, org_id) values (p_id, v_me, p_org);
  insert into alum.survey_response (org_id, survey_id, member_id, answers) values (p_org, p_id, case when s.anonymous then null else v_me end, v_clean);
  perform set_config('alum.quiet', '', true);
exception when unique_violation then raise exception 'You have already answered this survey';
end $$;

-- Results are counted in SQL. An anonymous survey with fewer than five answers shows only the count.
create or replace function alum.survey_results(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s alum.survey; v_n integer; v_elig integer; v_hide boolean; v_q jsonb;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can see survey results'; end if;
  select * into s from alum.survey where org_id = p_org and id = p_id;
  if s.id is null then raise exception 'Survey not found'; end if;
  select count(*) into v_n from alum.survey_response where survey_id = p_id;
  select count(*) into v_elig from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and alum._survey_aud(s, m.id);
  v_hide := s.anonymous and v_n < 5;
  if not v_hide then
    select jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'text', q.text, 'options', q.options,
      'answered', (select count(*) from alum.survey_response r where r.survey_id = p_id and r.answers ? q.id::text),
      'avg', case when q.type in ('scale', 'number') then (select round(avg((r.answers ->> q.id::text)::numeric), 2) from alum.survey_response r where r.survey_id = p_id and r.answers ? q.id::text) end,
      'counts', case when q.type in ('scale', 'choice') then (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
                    select r.answers ->> q.id::text k, count(*) c from alum.survey_response r where r.survey_id = p_id and r.answers ? q.id::text group by 1) z)
                 when q.type = 'multi' then (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
                    select e k, count(*) c from alum.survey_response r, jsonb_array_elements_text(r.answers -> q.id::text) e where r.survey_id = p_id and r.answers ? q.id::text group by 1) z) end,
      'texts', case when q.type = 'text' then (select coalesce(jsonb_agg(t order by t), '[]'::jsonb) from (
                    select left(r.answers ->> q.id::text, 500) t from alum.survey_response r where r.survey_id = p_id and r.answers ? q.id::text order by r.id limit 200) z) end
    ) order by q.pos, q.id) into v_q from alum.survey_question q where q.survey_id = p_id;
  end if;
  return jsonb_build_object('survey', jsonb_build_object('id', s.id, 'title', s.title, 'kind', s.kind, 'anonymous', s.anonymous, 'status', s.status, 'live', alum._survey_live(s)),
    'responses', v_n, 'eligible', v_elig, 'rate', case when v_elig > 0 then round(100.0 * v_n / v_elig, 1) end, 'suppressed', v_hide, 'questions', coalesce(v_q, '[]'::jsonb));
end $$;

-- One row per respondent for the CSV. Anonymous surveys carry no name.
create or replace function alum.survey_export(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s alum.survey; v_rows jsonb; v_n int;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can export survey answers'; end if;
  select * into s from alum.survey where org_id = p_org and id = p_id;
  if s.id is null then raise exception 'Survey not found'; end if;
  select count(*) into v_n from alum.survey_response where survey_id = p_id;
  if s.anonymous and v_n < 5 then raise exception 'An anonymous survey needs at least five answers before it can be exported'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', case when s.anonymous then null else m.full_name end, 'batch', case when s.anonymous then null else m.batch_year end, 'answers', r.answers) order by r.id), '[]'::jsonb)
    into v_rows from alum.survey_response r left join alum.member m on m.id = r.member_id where r.survey_id = p_id;
  perform alum.log_access(p_org, 'export', 'survey:' || p_id, 'Survey answers: ' || s.title);
  return jsonb_build_object('questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'text', q.text) order by q.pos, q.id), '[]'::jsonb) from alum.survey_question q where q.survey_id = p_id), 'rows', v_rows);
end $$;

-- ------------------------------------------------------------------ moderation queue (one screen)
create or replace function alum.moderation_queue(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can see this'; end if;
  return coalesce((select jsonb_agg(x order by x.at) from (
    select 'job' as kind, j.id::text as id, j.title as title, j.company as detail, null::text as who, j.created_at as at from alum.job j where j.org_id = p_org and j.moderation = 'pending'
    union all select 'achievement', p.id::text, p.title, left(p.body, 200), m.full_name, p.created_at from alum.post p left join alum.member m on m.id = p.member_id where p.org_id = p_org and p.status = 'pending'
    union all select 'group_report', r.id::text, 'Reported group post', r.reason, rp.full_name, r.created_at from alum.group_report r left join alum.member rp on rp.id = r.reporter_id where r.org_id = p_org and r.status = 'open'
    union all select 'photo', ph.id::text, coalesce(ph.caption, 'Event photo'), null, m.full_name, ph.created_at from alum.event_photo ph left join alum.member m on m.id = ph.member_id where ph.org_id = p_org and ph.status = 'pending'
    union all select 'business', b.id::text, b.name, b.industry, m.full_name, b.created_at from alum.business b left join alum.member m on m.id = b.member_id where b.org_id = p_org and b.status = 'pending'
    union all select 'yearbook', y.id::text, 'Yearbook entry', left(y.body, 200), m.full_name, y.created_at from alum.yearbook_entry y left join alum.member m on m.id = y.member_id where y.org_id = p_org and y.status = 'pending'
    union all select 'chat_report', c.id::text, 'Reported private message', c.reason, rp.full_name, c.created_at from alum.chat_report c join alum.member rp on rp.id = c.reporter_id where c.org_id = p_org and c.status = 'open'
  ) x), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ grants for everything this migration made
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'alum'::regnamespace and p.oid not in (select oid from _e_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' or f.proname in ('notify') then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
  grant execute on function alum._post_visible(uuid, text, bigint, integer, text), alum._post_edit(uuid, text, bigint, integer) to authenticated;
end $g$;
revoke all on function alum._post_notify() from public, anon, authenticated;

-- the audit trigger must stay off the private tables even though the event trigger attaches it on creation
drop trigger if exists audit_change on alum.chat_message;
drop trigger if exists audit_change on alum.chat_report;
drop trigger if exists audit_change on alum.survey_response;

notify pgrst, 'reload schema';
commit;
