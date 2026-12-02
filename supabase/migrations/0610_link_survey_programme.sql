-- 0610 Conditions check (links, 09-links.md §9): a programme's OBE alumni survey counts only that programme's alumni.
-- Before: alumni_campustwin_surveys sent a programme survey (PO attainment for one programme) to every verified alumnus
-- (or one batch), so alumni of other programmes rated this programme's outcomes and their answers counted in its PO
-- attainment (NBA SAR / NAAC).
-- Now:
--   * core.link_survey keeps the survey's programme (name and code) and campus; existing rows are filled from acad.obe_survey.
--   * obe_send_to_alumni sends programme name/code and the campus name too.
--   * alum.link_obe_survey_sent tells only that programme's alumni (and that campus's, when the member's campus is known)
--     and says so in the survey text.
--   * alum.link_survey_response_emit sends an answer back to CampusTwin only when the person answering is an alumnus of that
--     programme (core.link_survey_member_ok); other answers stay in Alumni only. Answers stay anonymous (no member id crosses).
--   Matching: member.programme equals the programme name, the code, or "code name" (case and spaces ignored); a member with
--   no programme does not count. Campus: must match when the member's campus is filled in.
-- Rebased on the LIVE definitions of 0592.

begin;

alter table core.link_survey add column if not exists programme_name text, add column if not exists programme_code text,
  add column if not exists campus text;

update core.link_survey l set programme_name = p.name, programme_code = p.code, campus = sc.name
  from acad.obe_survey s join public.school sc on sc.id = s.school_id left join public.programme p on p.id = s.programme_id
 where s.id = l.obe_survey_id and l.programme_name is null and p.id is not null;

create or replace function core.link_survey_member_ok(p_link core.link_survey, p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_link.programme_name is null and p_link.programme_code is null
      or exists (select 1 from alum.member m
                  where m.id = p_member and m.org_id = p_link.alum_org and m.status = 'verified' and m.merged_into is null
                    and nullif(btrim(m.programme), '') is not null
                    and lower(regexp_replace(btrim(m.programme), '\s+', ' ', 'g')) in (
                          lower(regexp_replace(btrim(coalesce(p_link.programme_name, '')), '\s+', ' ', 'g')),
                          lower(btrim(coalesce(p_link.programme_code, ''))),
                          lower(regexp_replace(btrim(coalesce(p_link.programme_code, '') || ' ' || coalesce(p_link.programme_name, '')), '\s+', ' ', 'g')))
                    and (nullif(btrim(m.campus), '') is null or p_link.campus is null or lower(btrim(m.campus)) = lower(btrim(p_link.campus))))
$$;
revoke all on function core.link_survey_member_ok(core.link_survey, bigint) from public, anon, authenticated, service_role;

create or replace function public.obe_send_to_alumni(p_survey bigint, p_batch integer default null::integer) returns text
language plpgsql security definer set search_path = '' as $$
declare s record; v_school bigint := public.current_school_id(); v_ev bigint; v_items jsonb;
begin
  select * into s from acad.obe_survey x where x.id = p_survey and x.school_id = v_school;
  if s.id is null then return 'Survey not found.'; end if;
  if not app.obe_survey_writer(s.kind, s.course_id) then return 'Only the people who run this survey can send it.'; end if;
  if s.kind <> 'alumni' then return 'Only alumni surveys go to Eternity Alumni.'; end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at <= now()) then return 'Open the survey first.'; end if;
  if not core.link_on_school(v_school, 'alumni_campustwin_surveys') then return 'The link with Eternity Alumni is switched off.'; end if;
  if p_batch is not null and p_batch not between 1950 and 2100 then return 'Choose a valid batch year.'; end if;
  if exists (select 1 from core.link_survey l where l.obe_survey_id = s.id) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'prompt', left(i.prompt, 300)) order by i.seq), '[]'::jsonb) into v_items
    from (select * from acad.obe_survey_item i where i.survey_id = s.id order by i.seq limit 60) i;
  if jsonb_array_length(v_items) = 0 then return 'Add the outcomes first.'; end if;
  v_ev := core.emit_link_event_school(v_school, 'campustwin', 'obe_survey.sent', jsonb_build_object(
            'survey_id', s.id, 'title', s.title, 'scale_max', s.scale_max, 'closes_at', s.closes_at, 'batch_year', p_batch,
            'institution', (select sc.name from public.school sc where sc.id = v_school),
            'programme', (select x.code || ' ' || x.name from public.programme x where x.id = s.programme_id),
            'programme_name', (select x.name from public.programme x where x.id = s.programme_id),
            'programme_code', (select x.code from public.programme x where x.id = s.programme_id),
            'campus', (select sc.name from public.school sc where sc.id = v_school),
            'items', v_items),
          'obe_survey.sent:' || s.id);
  if v_ev is null then return 'The link with Eternity Alumni is switched off.'; end if;
  return null;
end $$;

create or replace function alum.link_obe_survey_sent(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_sid bigint; v_max int; v_opts jsonb; v_map jsonb := '{}'::jsonb; i jsonb; v_q bigint; v_pos int := 0; v_batch int; s alum.survey;
  v_ls core.link_survey; v_pn text := nullif(btrim(p_event.payload ->> 'programme_name'), ''); v_pc text := nullif(btrim(p_event.payload ->> 'programme_code'), '');
  v_campus text := nullif(btrim(p_event.payload ->> 'campus'), '');
begin
  select l.* into v_ls from core.link_survey l where l.obe_survey_id = (p_event.payload ->> 'survey_id')::bigint;
  if v_ls.id is not null then return jsonb_build_object('alum_survey', v_ls.alum_survey_id, 'again', true); end if;
  if p_event.school_id is null or p_event.school_id not in (select x from core.account_schools(p_event.account_id) x) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select o.id into v_org from core.organisation o
   where o.id in (select x from core.account_orgs(p_event.account_id, 'alumni') x) order by o.created_at, o.id limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no alumni organisation'); end if;
  v_max := least(greatest(coalesce((p_event.payload ->> 'scale_max')::int, 5), 3), 10);
  select jsonb_agg(g::text order by g) into v_opts from generate_series(1, v_max) g;
  v_batch := nullif(p_event.payload ->> 'batch_year', '')::int;
  insert into alum.survey (org_id, title, kind, description, audience, batch_year, anonymous, opens_at, closes_at, status)
  values (v_org, left(coalesce(nullif(btrim(p_event.payload ->> 'title'), ''), 'Alumni survey'), 160), 'naac',
          left('Sent by ' || coalesce(p_event.payload ->> 'institution', 'your institution') || coalesce(' for ' || (p_event.payload ->> 'programme'), '')
               || '. Rate how well the programme prepared you for each outcome (1 = not at all, ' || v_max || ' = fully). Your answers are anonymous and help the programme improve.'
               || case when v_pn is not null or v_pc is not null
                       then ' Only answers from alumni of ' || coalesce(v_pn, v_pc) || ' count for the programme; if your programme is missing or wrong on your profile, ask the alumni office.'
                       else '' end, 2000),
          case when v_batch is null then 'all' else 'batch' end, v_batch, true, now(),
          case when nullif(p_event.payload ->> 'closes_at', '') is not null and (p_event.payload ->> 'closes_at')::timestamptz > now() + interval '1 minute'
               then (p_event.payload ->> 'closes_at')::timestamptz end, 'open')
  returning * into s;
  v_sid := s.id;
  for i in select x from jsonb_array_elements(coalesce(p_event.payload -> 'items', '[]'::jsonb)) x limit 60 loop
    v_pos := v_pos + 1;
    insert into alum.survey_question (org_id, survey_id, pos, type, text, options, required)
    values (v_org, v_sid, v_pos, 'scale', left(coalesce(nullif(btrim(i ->> 'prompt'), ''), 'Outcome'), 300), v_opts, false)
    returning id into v_q;
    v_map := v_map || jsonb_build_object(v_q::text, (i ->> 'id')::bigint);
  end loop;
  if v_map = '{}'::jsonb then raise exception 'The survey has no outcomes'; end if;
  insert into core.link_survey (account_id, school_id, obe_survey_id, alum_org, alum_survey_id, items, event_id, programme_name, programme_code, campus)
  values (p_event.account_id, p_event.school_id, (p_event.payload ->> 'survey_id')::bigint, v_org, v_sid, v_map, p_event.id, v_pn, v_pc, v_campus)
  returning * into v_ls;
  -- only the programme's own alumni are told
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select v_org, m.id, 'survey', v_sid::text, left('Survey: ' || s.title, 200) from alum.member m
   where m.org_id = v_org and m.status = 'verified' and m.merged_into is null and alum._survey_aud(s, m.id)
     and core.link_survey_member_ok(v_ls, m.id)
  on conflict (member_id, kind, ref) where read_at is null do nothing;
  return jsonb_build_object('alum_survey', v_sid, 'questions', (select count(*) from jsonb_object_keys(v_map)));
end $$;

create or replace function alum.link_survey_response_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l core.link_survey; v jsonb;
begin
  select * into l from core.link_survey where alum_survey_id = new.survey_id;
  if l.id is null then return null; end if;
  -- the person answering (anonymous surveys keep member_id empty: it is the signed-in member)
  if not core.link_survey_member_ok(l, coalesce(new.member_id, alum.my_member(new.org_id))) then return null; end if;
  select coalesce(jsonb_object_agg(l.items ->> e.key, (e.value #>> '{}')::int), '{}'::jsonb) into v
    from jsonb_each(new.answers) e
   where l.items ? e.key and jsonb_typeof(e.value) = 'number' and (e.value #>> '{}') ~ '^\d{1,2}$';
  if v = '{}'::jsonb then return null; end if;
  perform core.emit_link_event(new.org_id, 'alumni', 'obe_survey.answered',
            jsonb_build_object('obe_survey_id', l.obe_survey_id, 'school_id', l.school_id, 'ratings', v), 'obe_survey.answered:' || new.id);
  return null;
end $$;

revoke all on function public.obe_send_to_alumni(bigint, integer) from public, anon;
grant execute on function public.obe_send_to_alumni(bigint, integer) to authenticated;
revoke all on function alum.link_obe_survey_sent(core.link_event), alum.link_survey_response_emit() from public, anon, authenticated, service_role;

commit;
