-- 09 Eternity Desk: certificate requests (some issued with register numbers), grievances (routed, one confidential, one escalated),
-- general requests and emailed requests, for this campus's own Desk organisation (confirmed campus link). Nothing is mailed.
create temp table _dk on commit drop as
select q.id school_id, q.higher,
       (select case when s.university_id is not null or s.institution_type = 'university' then 'university' when s.institution_type = 'college' then 'college' else 'school' end
          from public.school s where s.id = q.id) edition,
       core.account_of_org((select org_id from public.school where id = q.id)) acc,
       core.campus_org_pref(core.account_of_org((select org_id from public.school where id = q.id)), 'desk', q.id) org
  from qa_s q;
do $$ declare r record; begin
  select * into r from _dk;
  if r.org is null or r.acc is distinct from 'a3e302b1-f20f-4dd0-994f-087ec2e9481a'::uuid then raise exception 'QA desk fill: no confirmed Desk link of the QA account for this campus, refusing'; end if;
  if not exists (select 1 from core.organisation o where o.id = r.org and o.account_id = r.acc) or not desk.subscribed(r.org) then raise exception 'QA desk fill: Desk organisation is not the QA account''s or not subscribed'; end if;
end $$;
create temp table _adm on commit drop as
select g.user_id from desk.role_grant g, _dk d where g.org_id = d.org and g.role = 'desk_admin' order by g.user_id limit 1;
do $$ begin if not exists (select 1 from _adm) then raise exception 'QA desk fill: the campus Desk has no desk admin'; end if; end $$;

-- act as the campus's desk admin inside this transaction (desk functions read auth.uid())
do $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from _adm), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select user_id::text from _adm), true);
end $$;

-- the desk admin joins the teams so cases can be routed and worked
insert into desk.team_member (org_id, team_id, user_id)
select d.org, t.id, a.user_id from _dk d cross join _adm a join desk.team_unit t on t.org_id = d.org and t.active
on conflict do nothing;

-- ordinary (non-grievance) request types, once
insert into desk.ticket_type (org_id, name, kind, description, audience, public, default_team_id, sort)
select d.org, x.n, 'request', x.ds, 'anyone', true,
       (select t.id from desk.team_unit t where t.org_id = d.org and t.grievance_key = x.team limit 1), x.so
  from _dk d cross join (values
    ('General request', 'Anything that does not fit another form.', 'academic', 100),
    ('Letter, NOC or recommendation', 'A letter from the office, a no-objection certificate or a recommendation.', 'academic', 110),
    ('ID card, library card or bus pass', 'New, lost or damaged cards and passes.', 'accounts', 120),
    ('Change of details', 'Correct a name, date of birth, phone number or address on record.', 'academic', 130)) x(n, ds, team, so)
 where not exists (select 1 from desk.ticket_type t where t.org_id = d.org and t.name = x.n);

-- ------------------------------------------------------------------ people used
create temp table _stu on commit drop as
select st.id, st.full_name, row_number() over (order by pg_temp.hz(st.id::text || 'dk', 100000), st.id) rn
  from public.student st where st.school_id = pg_temp.qa_id() and st.status = 'active';

-- ------------------------------------------------------------------ certificate requests
do $$
declare d record; v_type bigint; s record; r jsonb; v_tid bigint; v_id bigint; n int := 0; v_kind text; v_kinds text[];
        v_copies int; v_status text; v_ref text; v_when timestamptz;
begin
  select * into d from _dk;
  if exists (select 1 from desk.cert_request where school_id = d.school_id) then raise notice 'certificate requests already there'; return; end if;
  v_type := desk._cert_type(d.org);
  v_kinds := desk._cert_kinds(d.edition);
  for s in select * from _stu where rn <= 14 order by rn loop
    n := n + 1;
    v_kind := v_kinds[1 + (n % 3)];                                  -- bonafide / character / conduct for most
    if n in (4, 9) then v_kind := 'transfer'; end if;
    if d.edition <> 'school' and n in (6, 12) then v_kind := 'provisional_degree'; end if;
    if n = 13 then v_kind := 'fee'; end if;
    v_when := (timestamptz '2026-12-11 11:00+05:30') - make_interval(days => n * 2, mins => pg_temp.hz(s.id::text, 400));
    r := desk._create_ticket(d.org, jsonb_build_object('source', 'api', 'source_product', 'campustwin', 'source_ref', 'cert:qa-fill-' || n, 'type_id', v_type, 'kind', 'request',
           'subject', left(desk._cert_label(v_kind) || ' for ' || s.full_name, 200),
           'description', desk._cert_label(v_kind) || ', 1 copy' || E'\n' || 'Needed for: ' || (array['scholarship form','passport application','bank account','admission elsewhere','internship'])[1 + n % 5],
           'campus_ref', (select name from public.school where id = d.school_id), 'created_at', v_when,
           'requester', jsonb_build_object('name', s.full_name, 'person_ref', 'campustwin:student:' || s.id, 'kind', 'student', 'verified', true)), null);
    v_tid := (r ->> 'id')::bigint;
    update desk.ticket set campus_id = d.school_id where id = v_tid;
    insert into desk.cert_request (org_id, school_id, student_id, filed_by, kind, copies, purpose, ticket_id, idem, created_at, updated_at)
    values (d.org, d.school_id, s.id, 'student', v_kind, 1, (array['scholarship form','passport application','bank account','admission elsewhere','internship'])[1 + n % 5], v_tid, 'qa-fill-cert-' || n, v_when, v_when)
    returning id into v_id;
    -- progress: 1-7 issued with a register number, 8-9 being prepared, 10 rejected, 11 withdrawn, rest waiting
    if n <= 7 then
      perform desk.cert_start(d.org, v_id);
      perform desk.cert_issue(d.org, v_id, upper(left(v_kind, 3)) || '/' || (select slug from public.school where id = d.school_id) || '/2026/' || lpad(n::text, 4, '0'), (v_when::date + 1), null, 'Collect from the office.');
    elsif n in (8, 9) then perform desk.cert_start(d.org, v_id);
    elsif n = 10 then perform desk.cert_reject(d.org, v_id, 'Dues are pending. Please clear the library and fee dues first.');
    elsif n = 11 then update desk.cert_request set status = 'withdrawn', updated_at = now() where id = v_id;
                      update desk.ticket set status = 'closed', closed_at = now() where id = v_tid;
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ grievances
do $$
declare d record; s record; ty desk.ticket_type; r jsonb; v_tid bigint; n int := 0; v_when timestamptz; v_conf boolean; v_team bigint;
  v_keys text[]; v_subj text[] := array['Lectures are often cancelled without notice','Marks were totalled wrongly in the unit test','Fee receipt shows a late fee I do not owe','Water cooler on the second floor is not working','Bus arrives 30 minutes late every day',
     'Sports period is being taken for extra classes','Laboratory equipment is not enough for the batch','A senior is threatening juniors near the canteen','Wrong grade in the internal assessment','Hostel room has a leaking roof'];
begin
  select * into d from _dk;
  if exists (select 1 from desk.ticket t where t.org_id = d.org and t.kind = 'grievance') then raise notice 'grievances already there'; return; end if;
  v_keys := case when d.edition = 'school' then array['sc_teaching','sc_exam','sc_fees','sc_facilities','transport','sc_other','sc_bullying','sc_exam']
                 else array['he_teaching','he_exam','he_fees','he_facilities','he_hostel','he_other','he_ragging','he_exam'] end;
  for s in select * from _stu where rn between 20 and 27 order by rn loop
    n := n + 1;
    select * into ty from desk.ticket_type x where x.org_id = d.org and x.grievance_key = v_keys[n];
    continue when ty.id is null;
    v_when := (timestamptz '2026-12-10 10:00+05:30') - make_interval(days => n * 3, mins => pg_temp.hz(s.id::text, 300));
    r := desk._create_ticket(d.org, jsonb_build_object('source', 'api', 'source_product', 'campustwin', 'source_ref', 'grv:qa-fill-' || n, 'type_id', ty.id, 'kind', 'grievance',
           'subject', v_subj[1 + n], 'description', v_subj[1 + n] || '. It has been going on for some weeks and I would like it looked into.',
           'anonymous', false, 'campus_ref', (select name from public.school where id = d.school_id), 'created_at', v_when,
           'requester', jsonb_build_object('name', s.full_name, 'person_ref', 'campustwin:student:' || s.id, 'kind', 'student', 'verified', true)), null);
    v_tid := (r ->> 'id')::bigint;
    update desk.ticket set campus_id = d.school_id where id = v_tid;
    insert into desk.grievance_case (ticket_id, org_id, edition, filed_by, level, stage_due, path, created_at)
    values (v_tid, d.org, d.edition, 'student', 1, v_when + make_interval(days => coalesce(ty.stage_days, 7)),
            jsonb_build_array(jsonb_build_object('name', coalesce((select tu.name from desk.team_unit tu where tu.id = ty.default_team_id), (select cm.name from desk.committee cm where cm.id = ty.committee_id), 'The institution'), 'at', v_when)), v_when)
    on conflict (ticket_id) do nothing;
    -- routed to the cell's team (not confidential ones: those go to the committee)
    if ty.default_team_id is not null then
      update desk.ticket set team_id = ty.default_team_id, assignee_id = case when n % 2 = 0 then (select user_id from _adm) end,
             status = case n % 4 when 0 then 'in_progress' when 1 then 'open' when 2 then 'waiting' else 'resolved' end,
             resolved_at = case when n % 4 = 3 then v_when + interval '3 days' end
       where id = v_tid;
    end if;
    if n % 2 = 0 then
      insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via, created_at)
      values (d.org, v_tid, 'agent', (select user_id from _adm), 'Grievance cell', 'We have noted your concern and asked the office concerned to look into it. You will hear from us within the week.', false, 'agent', v_when + interval '1 day');
    end if;
    if n = 6 then   -- escalated to the next level
      update desk.grievance_case set level = 2, path = path || jsonb_build_array(jsonb_build_object('name', 'Dean and Registrar', 'at', v_when + interval '6 days')) where ticket_id = v_tid;
      update desk.ticket set priority = 'high', status = 'in_progress' where id = v_tid;
      insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via, created_at)
      values (d.org, v_tid, 'agent', (select user_id from _adm), 'Grievance cell', 'Not resolved at the first level within the time allowed; escalated to the next level.', true, 'agent', v_when + interval '6 days');
    end if;
  end loop;
  select count(*) into n from desk.ticket t where t.org_id = d.org and t.kind = 'grievance' and t.confidential;
  raise notice 'grievances: confidential cases %', n;
end $$;

-- ------------------------------------------------------------------ general requests (raised from CampusTwin) and emailed requests
do $$
declare d record; s record; r jsonb; v_tid bigint; n int := 0; v_when timestamptz; ty bigint; v_mid bigint;
  v_subj text[] := array['Need a NOC for an internship','Please correct my date of birth in the records','My ID card is lost, need a duplicate','Letter for visa application','Library card not working','Recommendation letter for higher studies'];
begin
  select * into d from _dk;
  if exists (select 1 from desk.ticket t where t.org_id = d.org and t.kind = 'request' and t.source_product = 'campustwin' and t.source_ref like 'myreq:qa-fill-%') then raise notice 'requests already there'; return; end if;
  for s in select * from _stu where rn between 40 and 45 order by rn loop
    n := n + 1;
    v_when := (timestamptz '2026-12-09 12:00+05:30') - make_interval(days => n * 2, mins => pg_temp.hz(s.id::text, 300));
    select t.id into ty from desk.ticket_type t where t.org_id = d.org and t.name = (array['Letter, NOC or recommendation','Change of details','ID card, library card or bus pass','Letter, NOC or recommendation','ID card, library card or bus pass','Letter, NOC or recommendation'])[n];
    r := desk._create_ticket(d.org, jsonb_build_object('source', 'api', 'source_product', 'campustwin', 'source_ref', 'myreq:qa-fill-' || n, 'type_id', ty, 'kind', 'request',
           'subject', v_subj[n], 'description', v_subj[n] || '. Kindly do the needful at the earliest.', 'campus_ref', (select name from public.school where id = d.school_id), 'created_at', v_when,
           'requester', jsonb_build_object('name', s.full_name, 'person_ref', 'campustwin:student:' || s.id, 'kind', 'student', 'verified', true)), null);
    v_tid := (r ->> 'id')::bigint;
    update desk.ticket set campus_id = d.school_id, team_id = (select default_team_id from desk.ticket_type where id = ty),
           status = case n % 3 when 0 then 'resolved' when 1 then 'open' else 'in_progress' end,
           resolved_at = case when n % 3 = 0 then v_when + interval '2 days' end where id = v_tid;
    if n % 3 = 0 then
      insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via, created_at)
      values (d.org, v_tid, 'agent', (select user_id from _adm), 'Office', 'Done. Please collect it from the office on any working day.', false, 'agent', v_when + interval '2 days');
    end if;
  end loop;
  -- three emailed requests from parents / outsiders
  n := 0;
  for s in select * from _stu where rn between 50 and 52 order by rn loop
    n := n + 1;
    v_when := (timestamptz '2026-12-08 09:30+05:30') - make_interval(days => n, mins => pg_temp.hz(s.id::text, 200));
    r := desk._create_ticket(d.org, jsonb_build_object('source', 'email', 'source_product', 'mail', 'source_ref', 'mail:qa-fill-' || n, 'kind', 'request',
           'subject', (array['Enquiry about the fee schedule','Request for a duplicate marksheet','Question about the hostel admission process'])[n],
           'description', (array['Please send me the fee schedule for next year.','I lost the marksheet of the last semester. How do I get a duplicate?','How can my daughter apply for the hostel next year?'])[n],
           'created_at', v_when, 'requester', jsonb_build_object('name', 'Parent of ' || s.full_name, 'email', 'parent.qa' || s.id || '@example.invalid', 'kind', 'other')), null);
    v_tid := (r ->> 'id')::bigint;
    update desk.ticket set campus_id = d.school_id, status = case n when 1 then 'resolved' else 'open' end, resolved_at = case when n = 1 then v_when + interval '1 day' end where id = v_tid;
    insert into desk.mail_message (org_id, direction, ticket_id, message_id, email, author_name, subject, body, disposition, received_at)
    values (d.org, 'in', v_tid, '<qa-fill-' || d.school_id || '-' || n || '@example.invalid>', 'parent.qa' || s.id || '@example.invalid', 'Parent of ' || s.full_name,
            (array['Enquiry about the fee schedule','Request for a duplicate marksheet','Question about the hostel admission process'])[n], 'Please help.', 'delivered', v_when);
    if n = 1 then
      insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via, created_at)
      values (d.org, v_tid, 'agent', (select user_id from _adm), 'Accounts office', 'The fee schedule is on the institution website under Admissions. We have also sent it by post.', false, 'email', v_when + interval '1 day');
    end if;
  end loop;
end $$;

-- nothing from this fill is mailed
update desk.mail_outbox set status = 'not_sent', last_error = 'qa-fill: seeded data, not sent'
 where org_id = (select org from _dk) and status in ('queued', 'sending', 'failed');
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
