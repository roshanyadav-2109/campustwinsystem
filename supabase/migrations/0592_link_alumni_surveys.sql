-- 0592 Product links (LINK-D, part 3): alumni_campustwin_surveys.
-- A CampusTwin OBE alumni survey (0491, kind 'alumni', PO-wise, Likert) is sent through Eternity Alumni to its verified
-- members; their answers come back into CampusTwin as obe_survey_response rows with source 'alumni_product' (the value 0491
-- reserved), so they count in indirect PO attainment like link answers. Answers stay anonymous: no member id crosses.
--
--   CampusTwin  public.obe_send_to_alumni(survey, batch)  the survey's owner (IQAC / HoD / programme coordinator) sends it;
--               emits obe_survey.sent once per survey (idempotency key obe_survey.sent:<id>).
--   Alumni      alum.link_obe_survey_sent(event)          handler: makes an open, anonymous Alumni survey ("naac" kind) with one
--               1..N scale question per outcome, tells the audience in the app, records core.link_survey.
--   Alumni      trigger on alum.survey_response            emits obe_survey.answered (ratings by CampusTwin item id only).
--   CampusTwin  acad.link_obe_survey_answered(event)      handler: validates with app.obe_clean_ratings and stores the answer
--               once per event (core.link_survey_answer); closed or full surveys take no more answers.
--   public.obe_alumni_link()                              what the Surveys screen shows (link on, sent surveys, answers).

begin;

select core.link_register('alumni_campustwin_surveys', 'alumni', 'campustwin', 'Alumni surveys for outcomes (NBA / NAAC)',
  'CampusTwin alumni surveys for programme outcomes are sent to your Eternity Alumni members, and their anonymous answers come back into outcome attainment.',
  '{}'::jsonb, 50::smallint);

create table if not exists core.link_survey (
  id             bigint generated always as identity primary key,
  account_id     uuid not null references core.institution_account(id) on delete cascade,
  school_id      bigint not null,
  obe_survey_id  bigint not null unique,
  alum_org       uuid not null,
  alum_survey_id bigint not null unique,
  items          jsonb not null default '{}'::jsonb,     -- {"<alum question id>": <obe item id>}
  event_id       bigint,
  created_at     timestamptz not null default now()
);
create index if not exists link_survey_account on core.link_survey (account_id);
create table if not exists core.link_survey_answer (
  event_id     bigint primary key,
  account_id   uuid not null references core.institution_account(id) on delete cascade,
  response_id  bigint,
  result       text not null,
  at           timestamptz not null default now()
);
alter table core.link_survey enable row level security;
alter table core.link_survey_answer enable row level security;
revoke all on core.link_survey, core.link_survey_answer from public, anon, authenticated;
grant select on core.link_survey, core.link_survey_answer to service_role;

-- ------------------------------------------------------------ CampusTwin: send (source)
create or replace function public.obe_send_to_alumni(p_survey bigint, p_batch integer default null) returns text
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
            'items', v_items),
          'obe_survey.sent:' || s.id);
  if v_ev is null then return 'The link with Eternity Alumni is switched off.'; end if;
  return null;
end $$;

-- ------------------------------------------------------------ Alumni: receive the survey (handler)
create or replace function alum.link_obe_survey_sent(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_sid bigint; v_max int; v_opts jsonb; v_map jsonb := '{}'::jsonb; i jsonb; v_q bigint; v_pos int := 0; v_batch int; s alum.survey; v_ls core.link_survey;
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
               || '. Rate how well the programme prepared you for each outcome (1 = not at all, ' || v_max || ' = fully). Your answers are anonymous and help the programme improve.', 2000),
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
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select v_org, m.id, 'survey', v_sid::text, left('Survey: ' || s.title, 200) from alum.member m
   where m.org_id = v_org and m.status = 'verified' and m.merged_into is null and alum._survey_aud(s, m.id)
  on conflict (member_id, kind, ref) where read_at is null do nothing;
  insert into core.link_survey (account_id, school_id, obe_survey_id, alum_org, alum_survey_id, items, event_id)
  values (p_event.account_id, p_event.school_id, (p_event.payload ->> 'survey_id')::bigint, v_org, v_sid, v_map, p_event.id);
  return jsonb_build_object('alum_survey', v_sid, 'questions', (select count(*) from jsonb_object_keys(v_map)));
end $$;

-- ------------------------------------------------------------ Alumni: an answer goes back (source trigger)
create or replace function alum.link_survey_response_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l core.link_survey; v jsonb;
begin
  select * into l from core.link_survey where alum_survey_id = new.survey_id;
  if l.id is null then return null; end if;
  select coalesce(jsonb_object_agg(l.items ->> e.key, (e.value #>> '{}')::int), '{}'::jsonb) into v
    from jsonb_each(new.answers) e
   where l.items ? e.key and jsonb_typeof(e.value) = 'number' and (e.value #>> '{}') ~ '^\d{1,2}$';
  if v = '{}'::jsonb then return null; end if;
  perform core.emit_link_event(new.org_id, 'alumni', 'obe_survey.answered',
            jsonb_build_object('obe_survey_id', l.obe_survey_id, 'school_id', l.school_id, 'ratings', v), 'obe_survey.answered:' || new.id);
  return null;
end $$;
drop trigger if exists zz_link_obe_answer on alum.survey_response;
create trigger zz_link_obe_answer after insert on alum.survey_response for each row execute function alum.link_survey_response_emit();

-- ------------------------------------------------------------ CampusTwin: store the answer (handler)
create or replace function acad.link_obe_survey_answered(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s acad.obe_survey; v jsonb; v_id bigint; v_school bigint := (p_event.payload ->> 'school_id')::bigint;
begin
  if exists (select 1 from core.link_survey_answer a where a.event_id = p_event.id) then return jsonb_build_object('again', true); end if;
  select x.* into s from acad.obe_survey x where x.id = (p_event.payload ->> 'obe_survey_id')::bigint and x.school_id = v_school;
  if s.id is null or s.kind <> 'alumni' or s.school_id not in (select y from core.account_schools(p_event.account_id) y)
     or not exists (select 1 from core.link_survey l where l.obe_survey_id = s.id and l.account_id = p_event.account_id) then
    insert into core.link_survey_answer (event_id, account_id, result) values (p_event.id, p_event.account_id, 'not this account');
    return jsonb_build_object('skipped', 'survey not in this account');
  end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at <= now())
     or (select count(*) from acad.obe_survey_response r where r.survey_id = s.id) >= s.max_responses then
    insert into core.link_survey_answer (event_id, account_id, result) values (p_event.id, p_event.account_id, 'closed');
    return jsonb_build_object('skipped', 'survey closed');
  end if;
  begin
    v := app.obe_clean_ratings(s.id, p_event.payload -> 'ratings');
  exception when others then
    insert into core.link_survey_answer (event_id, account_id, result) values (p_event.id, p_event.account_id, 'invalid');
    return jsonb_build_object('skipped', sqlerrm);
  end;
  insert into acad.obe_survey_response (school_id, survey_id, source, ratings) values (s.school_id, s.id, 'alumni_product', v) returning id into v_id;
  insert into core.link_survey_answer (event_id, account_id, response_id, result) values (p_event.id, p_event.account_id, v_id, 'stored');
  return jsonb_build_object('response', v_id);
end $$;

-- ------------------------------------------------------------ what the Surveys screen shows
create or replace function public.obe_alumni_link() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.current_school_id() is null or not coalesce(public.is_higher_ed(public.current_school_id()), false) then null
    else jsonb_build_object('on', core.link_on_school(public.current_school_id(), 'alumni_campustwin_surveys'),
      'sent', coalesce((select jsonb_object_agg(l.obe_survey_id::text, jsonb_build_object('at', l.created_at,
                 'answers', (select count(*) from acad.obe_survey_response r where r.survey_id = l.obe_survey_id and r.source = 'alumni_product')))
                from core.link_survey l join acad.obe_survey s on s.id = l.obe_survey_id
               where l.school_id = public.current_school_id() and app.obe_survey_reader(s.kind, s.course_id)), '{}'::jsonb),
      'pending', coalesce((select jsonb_agg((e.payload ->> 'survey_id')::bigint) from core.link_event e
                 where e.account_id = core.account_of_school(public.current_school_id()) and e.kind = 'obe_survey.sent' and e.status = 'pending'
                   and e.school_id = public.current_school_id()), '[]'::jsonb)) end
$$;

revoke all on function public.obe_send_to_alumni(bigint, integer), public.obe_alumni_link() from public, anon;
grant execute on function public.obe_send_to_alumni(bigint, integer), public.obe_alumni_link() to authenticated;
revoke all on function alum.link_obe_survey_sent(core.link_event), acad.link_obe_survey_answered(core.link_event), alum.link_survey_response_emit()
  from public, anon, authenticated, service_role;
select core.link_register_handler('obe_survey.sent', 'alumni_campustwin_surveys', 'alumni', 'alum.link_obe_survey_sent');
select core.link_register_handler('obe_survey.answered', 'alumni_campustwin_surveys', 'campustwin', 'acad.link_obe_survey_answered');

commit;
notify pgrst, 'reload schema';
