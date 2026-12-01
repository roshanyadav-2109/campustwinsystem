-- 0380: Eternity Alumni, package E (5/5): the moderation queue names the post behind a group report (ref), a committee roster alumni can read
-- with names, and the demo content for engagement (hook name demo_extend_e, called by alum.demo_rebuild()).
-- Demo only: made-up people and numbers; nothing here runs outside the demo organisation. Idempotent functions.
begin;

-- group reports carry the id of the reported post so one decision can hide it
create or replace function alum.moderation_queue(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'moderator') then raise exception 'Only the office or a moderator can see this'; end if;
  return coalesce((select jsonb_agg(x order by x.at) from (
    select 'job' as kind, j.id::text as id, null::text as ref, j.title as title, j.company as detail, null::text as who, j.created_at as at from alum.job j where j.org_id = p_org and j.moderation = 'pending'
    union all select 'achievement', p.id::text, null, p.title, left(p.body, 200), m.full_name, p.created_at from alum.post p left join alum.member m on m.id = p.member_id where p.org_id = p_org and p.status = 'pending'
    union all select 'group_post', g.id::text, null, 'Held group post', left(g.body, 200), m.full_name, g.created_at from alum.group_post g left join alum.member m on m.id = g.member_id where g.org_id = p_org and g.status = 'held'
    union all select 'group_report', r.id::text, r.post_id::text, 'Reported group post', r.reason, rp.full_name, r.created_at from alum.group_report r left join alum.member rp on rp.id = r.reporter_id where r.org_id = p_org and r.status = 'open'
    union all select 'photo', ph.id::text, null, coalesce(ph.caption, 'Event photo'), null, m.full_name, ph.created_at from alum.event_photo ph left join alum.member m on m.id = ph.member_id where ph.org_id = p_org and ph.status = 'pending'
    union all select 'business', b.id::text, null, b.name, b.industry, m.full_name, b.created_at from alum.business b left join alum.member m on m.id = b.member_id where b.org_id = p_org and b.status = 'pending'
    union all select 'yearbook', y.id::text, null, 'Yearbook entry', left(y.body, 200), m.full_name, y.created_at from alum.yearbook_entry y left join alum.member m on m.id = y.member_id where y.org_id = p_org and y.status = 'pending'
    union all select 'chat_report', c.id::text, null, 'Reported private message', c.reason, rp.full_name, c.created_at from alum.chat_report c join alum.member rp on rp.id = c.reporter_id where c.org_id = p_org and c.status = 'open'
  ) x), '[]'::jsonb);
end $$;
revoke all on function alum.moderation_queue(uuid) from public, anon;
grant execute on function alum.moderation_queue(uuid) to authenticated, service_role;

-- Current office-bearers of every committee with their names (office-bearers are public to alumni by nature of the post).
create or replace function alum.committee_roster(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if alum.role(p_org) is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('committee_id', x.committee_id, 'name', coalesce(m.full_name, x.person_name), 'batch_year', m.batch_year, 'role', x.role, 'role_title', x.role_title,
        'term_start', x.term_start, 'term_end', x.term_end) order by x.committee_id, case x.role when 'president' then 1 when 'vice_president' then 2 when 'secretary' then 3 when 'joint_secretary' then 4 when 'treasurer' then 5 when 'patron' then 6 else 7 end)
      from alum.committee_member x left join alum.member m on m.id = x.member_id and m.erased_at is null
     where x.org_id = p_org and x.term_start <= current_date and (x.term_end is null or x.term_end >= current_date)), '[]'::jsonb);
end $$;
revoke all on function alum.committee_roster(uuid) from public, anon;
grant execute on function alum.committee_roster(uuid) to authenticated, service_role;

-- ------------------------------------------------------------------ demo content
create or replace function alum.demo_extend_e(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_admin uuid := (p_users ->> 'admin')::uuid; u_alum uuid := (p_users ->> 'alumnus')::uuid;
  v_me bigint; v_other bigint; sv bigint; q record; v_ans jsonb; i int := 0; m record; el bigint; pp bigint; pt bigint; nn bigint[] := '{}'; v_n bigint; cm bigint; th bigint; v_ids bigint[];
begin
  select id into v_me from alum.member where org_id = p_org and user_id = u_alum limit 1;
  select array_agg(id order by id) into v_ids from (select id from alum.member where org_id = p_org and status = 'verified' and kind = 'alumnus' and id is distinct from v_me order by id limit 14) z;

  -- association details, contributions, bands (as the office admin)
  perform alum._demo_as(u_admin);
  perform alum.association_save(p_org, 'Eternity College Alumni Association', 'DEMO/REG/1998/042', 1998, 'Societies Registration Act (demo)', null, 'Eternity College, Ring Road, Bengaluru', 'Demo data: not a real registration.');
  perform alum.naac_bands_defaults(p_org);
  insert into alum.contribution (org_id, kind, description, amount, fy, proof_url) values
    (p_org, 'in_kind', 'Laboratory equipment donated by the batch of 2010 (demo)', 250000, alum._fy_of(current_date), 'https://example.test/proof/lab-equipment'),
    (p_org, 'cash', 'Library books fund (demo)', 75000, alum._fy_of(current_date), null),
    (p_org, 'cash', 'Scholarship corpus top-up (demo)', 400000, alum._fy_of(current_date) - 1, 'https://example.test/proof/corpus');
  perform alum.privacy_save(p_org, 'Demo notice. The alumni office keeps the details you give us to run the network, to verify you, to invite you to events and to report to regulators in counts only. You choose what other alumni see. Ask the office to erase your data at any time.', 'privacy@example.test', 84);
  perform alum.engagement_setting_save(p_org, 5, 10, 10, 5, 20, 12, true);

  -- news: a pinned announcement, a news item, a featured achievement and one waiting for approval
  perform alum._demo_as(null);
  insert into alum.post (org_id, title, body, kind, pinned, status) values
    (p_org, 'Annual alumni meet: save the date', 'The annual meet is on the first Saturday of next month on campus. Registration is under Events. Bring a batchmate.', 'announcement', true, 'published'),
    (p_org, 'New scholarship fund crosses its first target', 'Thanks to gifts from eleven batches the scholarship fund reached its first milestone. (Demo)', 'news', false, 'published');
  if v_ids is not null then
    insert into alum.post (org_id, title, body, kind, featured, status, member_id, proof_url) values
      (p_org, 'Promoted to Director of Engineering', 'A batch of 2012 alumnus was promoted at a software company this month. (Demo)', 'achievement', true, 'published', v_ids[3], 'https://example.test/proof/promotion');
  end if;
  if v_me is not null then
    insert into alum.post (org_id, title, body, kind, status, member_id) values (p_org, 'Paper accepted at a national conference', 'My paper on rural credit was accepted. (Demo, waiting for the office)', 'achievement', 'pending', v_me);
  end if;
  insert into alum.newsletter (org_id, subject, intro, items, status, published_at) values
    (p_org, 'Alumni update', 'Here is what happened this month. (Demo)', '[{"kind":"post","id":0,"title":"Annual alumni meet: save the date","line":"First Saturday of next month"}]'::jsonb, 'published', now() - interval '2 days');

  -- the alumni feedback survey (template), open, with answers from alumni
  perform alum._demo_as(u_admin);
  sv := alum.survey_from_template(p_org, 'naac_feedback');
  perform alum.survey_publish(p_org, sv);
  perform alum._demo_as(null);
  if v_ids is not null then
    for m in select unnest(v_ids) id loop
      i := i + 1;
      select jsonb_object_agg(q2.id::text, case q2.type when 'scale' then to_jsonb(3 + ((i + q2.pos) % 3)) when 'choice' then to_jsonb(case when i % 5 = 0 then 'Maybe'::text else 'Yes'::text end)
                                                when 'text' then to_jsonb('More industry projects, please. (Demo)'::text) else null end)
        into v_ans from alum.survey_question q2 where q2.survey_id = sv and (q2.type in ('scale', 'choice') or (q2.type = 'text' and q2.pos = 6 and i % 3 = 0));
      insert into alum.survey_done (survey_id, member_id, org_id) values (sv, m.id, p_org);
      insert into alum.survey_response (org_id, survey_id, member_id, answers) values (p_org, sv, m.id, v_ans);
    end loop;
  end if;

  -- a private conversation (between the demo alumnus and another alumnus)
  if v_me is not null and v_ids is not null then
    v_other := v_ids[1];
    insert into alum.chat_thread (org_id, kind, key) values (p_org, 'direct', 'd:' || least(v_me, v_other) || ':' || greatest(v_me, v_other)) returning id into th;
    insert into alum.chat_participant (org_id, thread_id, member_id) values (p_org, th, v_me), (p_org, th, v_other);
    insert into alum.chat_message (org_id, thread_id, sender_id, body, created_at) values
      (p_org, th, v_other, 'Hi! Are you coming to the annual meet?', now() - interval '3 hours'), (p_org, th, v_me, 'Yes, registering today. Shall we sit with the 2012 batch?', now() - interval '2 hours'),
      (p_org, th, v_other, 'Perfect, see you there. (Demo conversation)', now() - interval '1 hour');
    perform alum.notify(p_org, v_me, 'message', th::text);
  end if;

  -- an election open for voting: three posts, candidates, and eight votes already in (the demo alumnus can still vote)
  perform alum._demo_as(u_admin);
  el := alum.election_save(p_org, null, 'Alumni association committee election', 'Elect the next committee for a two-year term. (Demo)', 'association', null, 'all_verified',
                           now() + interval '1 hour', now() + interval '2 days', now() + interval '3 days', now() + interval '10 days');
  pp := alum.election_post_save(p_org, el, null, 'President', 1);
  pt := alum.election_post_save(p_org, el, null, 'Secretary', 1);
  perform alum.election_post_save(p_org, el, null, 'Treasurer', 1);
  perform alum.election_publish(p_org, el);
  perform alum._demo_as(null);
  update alum.election set nom_opens = now() - interval '5 days', nom_closes = now() - interval '2 days', vote_opens = now() - interval '1 day', vote_closes = now() + interval '5 days' where id = el;
  if v_ids is not null then
    insert into alum.election_nomination (org_id, election_id, post_id, member_id, nominated_by, statement, status)
    select p_org, el, p.id, v_ids[((p.pos + k) % 10) + 1], v_ids[((p.pos + k) % 10) + 1], 'I would like to serve our alumni. (Demo)', 'accepted'
      from alum.election_post p cross join generate_series(0, 1) k where p.election_id = el;
    for i in 1..8 loop
      insert into alum.election_voted (election_id, member_id, org_id) values (el, v_ids[i], p_org);
      insert into alum.election_ballot (org_id, election_id, post_id, nomination_id)
      select p_org, el, n.post_id, n.id from (select distinct on (post_id) id, post_id from alum.election_nomination where election_id = el order by post_id, ((id + i) % 2), id) n;
    end loop;
  end if;

  -- the association committee with a public page, a past meeting and a resolution
  perform alum._demo_as(u_admin);
  cm := alum.committee_save(p_org, null, 'Alumni Association Committee', null, 'The elected committee of the Eternity College Alumni Association. (Demo)', true, 'demo-committee');
  perform alum._demo_as(null);
  if v_ids is not null then
    insert into alum.committee_member (org_id, committee_id, member_id, role, term_start, term_end) values
      (p_org, cm, v_ids[2], 'president', current_date - 400, current_date + 330), (p_org, cm, v_ids[4], 'vice_president', current_date - 400, current_date + 330),
      (p_org, cm, v_ids[5], 'secretary', current_date - 400, current_date + 330), (p_org, cm, v_ids[6], 'treasurer', current_date - 400, current_date + 330),
      (p_org, cm, v_ids[7], 'member', current_date - 400, current_date + 330), (p_org, cm, v_ids[8], 'member', current_date - 400, current_date + 330);
  end if;
  insert into alum.committee_meeting (org_id, committee_id, kind, held_on, title, resolution_no, minutes, is_public) values
    (p_org, cm, 'agm', current_date - 60, 'Annual general meeting', null, E'Present: office-bearers and 62 members.\nThe accounts for the year were presented and adopted.\nThe scholarship fund target was raised. (Demo minutes)', true),
    (p_org, cm, 'resolution', current_date - 60, 'Open the Bengaluru and Dubai chapters', 'R-1', 'Resolved to open two city chapters and appoint organisers. (Demo)', true),
    (p_org, cm, 'meeting', current_date - 20, 'Executive meeting', null, 'Internal discussion of the budget for the annual meet. (Demo, not public)', false);

  -- a few alumni opted in to the leaderboard; some communications consent so the newsletter queue has rows
  if v_ids is not null then
    insert into alum.consent (org_id, member_id, purpose, granted, version) select p_org, x, 'leaderboard', true, 'v1' from unnest(v_ids[1:5]) x;
    insert into alum.consent (org_id, member_id, purpose, granted, version) select p_org, x, 'communications', true, 'v1' from unnest(v_ids[1:8]) x;
  end if;
end $fn$;
revoke all on function alum.demo_extend_e(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
