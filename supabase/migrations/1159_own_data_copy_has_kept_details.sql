-- 1159: the copy of their own data an alumnus or a placement student downloads also carries the details kept from the
-- earlier software (1155, 1156), private ones included: it is their own data. Nothing else in the two functions changes.

CREATE OR REPLACE FUNCTION alum.my_data_export(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me bigint := alum.my_member(p_org); v jsonb;
begin
  if v_me is null then raise exception 'Only a verified alumnus can export their data'; end if;
  select jsonb_build_object('exported_at', now(), 'organisation', (select o.name from core.organisation o where o.id = p_org),
    'profile', (select to_jsonb(m) - 'org_id' - 'user_id' - 'edited_by_member' - 'merged_into' - 'verified_by' from alum.member m where m.id = v_me),
    'other_details', coalesce((select jsonb_agg(jsonb_build_object('heading', d.heading, 'value', d.value) order by d.heading) from alum.member_detail d where d.member_id = v_me and not d.removed), '[]'),
    'career', coalesce((select jsonb_agg(to_jsonb(c) - 'org_id' order by c.id) from alum.career c where c.member_id = v_me), '[]'),
    'study', coalesce((select jsonb_agg(to_jsonb(s) - 'org_id' order by s.id) from alum.study s where s.member_id = v_me), '[]'),
    'privacy', coalesce((select jsonb_agg(jsonb_build_object('field', p.field, 'visible_to', p.visible_to)) from alum.privacy p where p.member_id = v_me), '[]'),
    'consent_log', coalesce((select jsonb_agg(jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'version', c.version, 'at', c.at) order by c.at) from alum.consent c where c.member_id = v_me), '[]'),
    'event_registrations', coalesce((select jsonb_agg(jsonb_build_object('event', e.title, 'starts_at', e.starts_at, 'status', r.status, 'guests', r.guests, 'checked_in_at', r.checked_in_at) order by e.starts_at)
                                       from alum.registration r join alum.event e on e.id = r.event_id where r.member_id = v_me), '[]'),
    'donations', coalesce((select jsonb_agg(jsonb_build_object('amount', d.amount, 'date', d.donated_on, 'mode', d.mode, 'receipt_number', d.receipt_number, 'status', d.status) order by d.donated_on) from alum.donation d where d.member_id = v_me), '[]'),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('plan', x.plan_name, 'amount', x.amount, 'status', x.status, 'starts_on', x.starts_on, 'ends_on', x.ends_on, 'receipt_number', x.receipt_number) order by x.id) from alum.membership x where x.member_id = v_me), '[]'),
    'surveys_answered', coalesce((select jsonb_agg(jsonb_build_object('survey', s.title, 'at', d.at) order by d.at) from alum.survey_done d join alum.survey s on s.id = d.survey_id where d.member_id = v_me), '[]'),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('title', p.title, 'kind', p.kind, 'status', p.status, 'at', p.created_at) order by p.id) from alum.post p where p.member_id = v_me), '[]'),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('at', c.created_at, 'body', c.body) order by c.id) from alum.chat_message c where c.sender_id = v_me), '[]'))
  into v;
  return v;
end $function$
;
CREATE OR REPLACE FUNCTION plc.my_data_export(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me bigint := plc.my_student(p_org); v jsonb; v_x jsonb;
begin
  if v_me is null then raise exception 'Only a student can export their data' using errcode = '42501'; end if;
  select jsonb_build_object('exported_at', now(), 'organisation', (select o.name from core.organisation o where o.id = p_org),
    'record', (select to_jsonb(s) - 'org_id' - 'user_id' - 'status_by' - 'verified_by' from plc.student s where s.id = v_me),
    'profile', (select to_jsonb(p) - 'org_id' - 'photo_key' from plc.student_profile p where p.student_id = v_me),
    'other_details', coalesce((select jsonb_agg(jsonb_build_object('heading', d.heading, 'value', d.value) order by d.heading) from plc.student_detail d where d.student_id = v_me and not d.removed), '[]'),
    'terms', coalesce((select jsonb_agg(to_jsonb(t) - 'org_id' order by t.term) from plc.academic_term t where t.student_id = v_me), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'title', c.title, 'status', c.status, 'uploaded', c.created_at) order by c.id) from plc.credential c where c.student_id = v_me), '[]'),
    'resumes', coalesce((select jsonb_agg(jsonb_build_object('title', r.title, 'template', r.template_key, 'data', r.data, 'updated_at', r.updated_at) order by r.id) from plc.resume r where r.student_id = v_me), '[]'),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('job', j.title, 'company', c.name, 'status', a.status, 'applied_at', a.applied_at) order by a.applied_at)
                                from plc.application a join plc.job j on j.id = a.job_id join plc.company c on c.id = j.company_id where a.student_id = v_me), '[]'),
    'consent_log', coalesce((select jsonb_agg(jsonb_build_object('drive_id', c.drive_id, 'scope', c.scope, 'status', c.status, 'version', c.text_version, 'at', c.at) order by c.at) from plc.consent c where c.student_id = v_me), '[]'),
    'trainings', coalesce((select jsonb_agg(jsonb_build_object('training', t.name, 'status', e.status, 'enrolled_at', e.enrolled_at) order by e.id) from plc.enrolment e join plc.training t on t.id = e.training_id where e.student_id = v_me), '[]'),
    'tests', coalesce((select jsonb_agg(jsonb_build_object('test', t.title, 'status', a.status, 'score', a.score, 'max_score', a.max_score, 'submitted_at', a.submitted_at) order by a.id) from plc.test_attempt a join plc.test t on t.id = a.test_id where a.student_id = v_me), '[]'))
  into v;
  if to_regclass('plc.offer') is not null then
    execute $q$ select coalesce(jsonb_agg(jsonb_build_object('company', c.name, 'title', o.title, 'kind', o.kind, 'ctc_total', o.ctc_total, 'status', o.status, 'offered_on', o.offered_on) order by o.id), '[]')
                  from plc.offer o join plc.company c on c.id = o.company_id where o.student_id = $1 $q$ into v_x using v_me;
    v := v || jsonb_build_object('offers', v_x);
  end if;
  perform plc.log_access(p_org, 'export', 'student:' || v_me, 'Own data export');
  return v;
end $function$
;

notify pgrst, 'reload schema';
