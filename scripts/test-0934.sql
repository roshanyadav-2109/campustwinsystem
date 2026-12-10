-- Self-test for 0934 (exam pay moves to HR). Rolled-back dry run; raises on failure.
-- A college campus and its HR + Finance organisations in one account. The exam cell records duties (invigilation by role,
-- scripts evaluated, papers set and moderated), certifies them to HR once the last paper is over; HR matches people only
-- through confirmed staff links, sets rates, approves (never its own pay), pays with payroll (one-time earning) or as a
-- separate payout that Finance posts. The teacher sees "Exam duties and pay". CampusTwin keeps no money.
create or replace function pg_temp.as_u(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(),
                     'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  execute 'set local role authenticated';
end $f$;
create or replace function pg_temp.sup() returns void language plpgsql as $f$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $f$;
grant execute on function pg_temp.as_u(uuid), pg_temp.sup() to public;

do $t$
declare
  ucoe uuid := gen_random_uuid(); upay uuid := gen_random_uuid(); uhead uuid := gen_random_uuid(); uteach uuid := gen_random_uuid();
  uown uuid := gen_random_uuid(); uother uuid := gen_random_uuid();
  sc bigint; a uuid; h uuid := gen_random_uuid(); f uuid := gen_random_uuid(); h2 uuid := gen_random_uuid();
  yr bigint; cls bigint; sub bigint; atype bigint; ses bigint; ses2 bigint; pap bigint; pap2 bigint; room bigint; stu bigint;
  s_coe bigint; s1 bigint; s2 bigint; s3 bigint; s4 bigint; e1 bigint; e2 bigint; e4 bigint;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; t text; j jsonb; n int; b bigint; v_ids bigint[]; i3 bigint[]; i4 bigint[]; isq bigint[]; i1 bigint[]; ih bigint[]; v_po bigint; r record; v_run bigint; v_m date;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-0934-' || x || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[ucoe, upay, uhead, uteach, uown, uother]) x;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 0934 College', 'qa-0934-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc;
  a := core.account_of_school(sc);
  if a is null then raise exception '0934 SETUP: campus has no account'; end if;
  if not core.account_subscribed(a, 'campustwin') then
    insert into core.subscription (org_id, product_code, status) select org_id, 'campustwin', 'active' from public.school where id = sc;
  end if;
  insert into core.organisation (id, name, account_id) values (h, 'QA 0934 HR', a), (f, 'QA 0934 Books', a);
  insert into core.organisation (id, name) values (h2, 'QA 0934 Other HR');
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active'), (f, 'finance', 'active'), (h2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, uhead, 'owner', 'active');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uhead)::text, true); perform fin.setup(f, '29', null); perform set_config('request.jwt.claims', '', true);
  insert into hr.role_grant (org_id, user_id, role) values (h, upay, 'payroll'), (h, uhead, 'hr_head'), (h2, uother, 'payroll');

  -- CampusTwin people
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA934 Principal', 'qa-934-p@example.com', 'principal') returning id into s_coe;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ucoe, 'staff', 'QA934 Principal', sc, s_coe);
  insert into public.staff (school_id, full_name, employee_code, role) values (sc, 'QA934 Asha', 'T1', 'subject_teacher') returning id into s1;
  insert into public.staff (school_id, full_name, employee_code, role) values (sc, 'QA934 Bala', 'T2', 'subject_teacher') returning id into s2;
  insert into public.staff (school_id, full_name, employee_code, role) values (sc, 'QA934 Chetan', 'T3', 'subject_teacher') returning id into s3;
  insert into public.staff (school_id, full_name, employee_code, role) values (sc, 'QA934 Payroll Clerk', 'P1', 'subject_teacher') returning id into s4;
  -- HR people; only Asha, Bala and the payroll clerk are linked (confirmed staff links); Chetan is not
  insert into hr.employee (org_id, code, full_name, user_id) values (h, 'T1', 'QA934 Asha', uteach) returning id into e1;
  insert into hr.employee (org_id, code, full_name) values (h, 'T2', 'QA934 Bala') returning id into e2;
  insert into hr.employee (org_id, code, full_name, user_id) values (h, 'P1', 'QA934 Payroll Clerk', upay) returning id into e4;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by) values
    (a, sc, s1, h, e1, 'T1', 'code'), (a, sc, s2, h, e2, 'T2', 'code'), (a, sc, s4, h, e4, 'P1', 'code');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a, sc, 'hr', h, true);

  -- an exam that is over (paper yesterday) and one still to come
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 934', v_today - 60, v_today + 300, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA934 BSc 1', 13, 'senior') returning id into cls;
  insert into public.subject (school_id, name, code) values (sc, 'QA934 Physics', 'QA934P') returning id into sub;
  insert into exam.assessment_type (school_id, code, name) values (sc, 'qa934', 'QA 934 End semester') returning id into atype;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id) values (sc, yr, 'QA934 End Sem', 1, atype) returning id into ses;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id) values (sc, yr, 'QA934 Later', 1, atype) returning id into ses2;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (sc, ses, cls, sub, v_today - 1, '09:00', '12:00', 100) returning id into pap;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (sc, ses2, cls, sub, v_today + 5, '09:00', '12:00', 100) returning id into pap2;
  insert into exam.exam_room (school_id, name, capacity) values (sc, 'QA934 Hall', 40) returning id into room;
  insert into exam.exam_duty (school_id, session_id, exam_date, starts_at, room_id, staff_id, role) values
    (sc, ses, v_today - 1, '09:00', room, s1, 'invigilator'), (sc, ses, v_today - 2, '09:00', room, s1, 'invigilator'),
    (sc, ses, v_today - 1, '14:00', room, s1, 'chief'), (sc, ses, v_today - 1, '09:00', room, s3, 'invigilator'),
    (sc, ses, v_today - 1, '09:00', room, s4, 'invigilator'), (sc, ses, v_today - 1, '09:00', room, s2, 'squad');
  insert into exam.question_paper (school_id, paper_id, setter_id, moderator_id, status) values (sc, pap, s2, s1, 'approved');
  insert into public.student (school_id, full_name, admission_no, status) values (sc, 'QA934 Student', 'Q934S', 'active') returning id into stu;
  insert into exam.exam_script (school_id, paper_id, student_id, code, evaluator_id, status, marks) values (sc, pap, stu, 'QA934C1', s2, 'marked', 40);

  -- A. the exam cell's statement has counts only; old money functions and tables are gone
  perform pg_temp.as_u(ucoe);
  select * into r from public.exam_duty_summary(ses) x where x.staff_id = s1;
  if r.invigilation <> 2 or r.chief <> 1 or r.papers_moderated <> 1 then raise exception '0934 A1: summary %', row_to_json(r); end if;
  select * into r from public.exam_duty_summary(ses) x where x.staff_id = s2;
  if r.scripts <> 1 or r.papers_set <> 1 or r.squad <> 1 then raise exception '0934 A2: summary %', row_to_json(r); end if;
  perform pg_temp.sup();
  if to_regprocedure('public.exam_remuneration(bigint)') is not null or to_regprocedure('public.mark_remuneration_paid(bigint,bigint[],date,text)') is not null
     or to_regprocedure('public.set_exam_rates(bigint,jsonb)') is not null or to_regclass('exam.exam_rate') is not null or to_regclass('exam.exam_remuneration_paid') is not null then
    raise exception '0934 A3: old remuneration objects still there'; end if;
  if has_function_privilege('authenticated', 'exam._duty_counts(bigint)', 'execute') or has_function_privilege('authenticated', 'hr._exam_pay_month(uuid)', 'execute')
     or has_function_privilege('authenticated', 'hr._exam_campus_ok(uuid,bigint)', 'execute') or has_function_privilege('authenticated', 'exam.link_duties(bigint,bigint)', 'execute')
     or has_function_privilege('authenticated', 'hr.link_exam_duties(core.link_event)', 'execute') or has_function_privilege('authenticated', 'hr.link_exam_payout_info(bigint)', 'execute')
     or has_function_privilege('authenticated', 'fin.link_exam_payout(core.link_event)', 'execute') then
    raise exception '0934 A4: an internal helper is open to signed-in people'; end if;

  -- B. link off: nothing is sent
  perform pg_temp.as_u(ucoe);
  j := public.exam_duties_hr_status(ses);
  if (j ->> 'link_on')::boolean or not (j ->> 'can_send')::boolean then raise exception '0934 B1: status %', j; end if;
  begin perform public.exam_duties_send_hr(ses); raise exception '0934 B2: sent with the link off';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%Linked products%' then raise exception '0934 B2: %', sqlerrm; end if; end;
  perform pg_temp.sup();
  if exists (select 1 from core.link_event where account_id = a and kind = 'exam.duties_sent') then raise exception '0934 B3: event with the link off'; end if;

  -- C. link on: an exam still running is refused; a finished one is sent, HR receives it once
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'campustwin_hr_exam_pay', true);
  perform pg_temp.as_u(ucoe);
  begin perform public.exam_duties_send_hr(ses2); raise exception '0934 C1: sent before the last paper';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%last paper is over%' then raise exception '0934 C1: %', sqlerrm; end if; end;
  t := public.exam_duties_send_hr(ses);
  if t not like 'Sent 8 duty lines%' then raise exception '0934 C2: %', t; end if;
  perform pg_temp.sup();
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select id into b from hr.exam_pay_batch where org_id = h and campus_id = sc and session_ref = ses;
  if b is null then raise exception '0934 C3: no batch in HR (%)', (select last_error from core.link_event where account_id = a and kind = 'exam.duties_sent'); end if;
  if (select count(*) from hr.exam_pay_item where batch_id = b) <> 8 then raise exception '0934 C4: % items', (select count(*) from hr.exam_pay_item where batch_id = b); end if;
  if (select employee_id from hr.exam_pay_item where batch_id = b and staff_ref = s3) is not null then raise exception '0934 C5: unlinked person matched'; end if;
  if (select employee_id from hr.exam_pay_item where batch_id = b and staff_ref = s1 and duty_type = 'invigilation') <> e1 then raise exception '0934 C6: Asha not matched'; end if;
  perform core.link_dispatch(200);
  if (select count(*) from hr.exam_pay_batch where org_id = h) <> 1 or (select count(*) from hr.exam_pay_item where batch_id = b) <> 8 then raise exception '0934 C7: twice'; end if;

  -- D. HR sets rates (payroll mode) and approves; refusals: unmatched person, own pay, a duty without a rate, someone outside
  i3 := array(select id from hr.exam_pay_item where batch_id = b and staff_ref = s3);
  i4 := array(select id from hr.exam_pay_item where batch_id = b and staff_ref = s4);
  isq := array(select id from hr.exam_pay_item where batch_id = b and staff_ref = s2 and duty_type = 'squad');
  i1 := array(select id from hr.exam_pay_item where batch_id = b and staff_ref = s1);
  perform pg_temp.as_u(uother);
  begin perform * from hr.exam_pay_batches(h); raise exception '0934 D1: another organisation''s payroll sees the batches';
  exception when others then if sqlerrm like '0934%' then raise; end if; end;
  perform pg_temp.as_u(uteach);
  begin perform * from hr.exam_pay_items(h, b); raise exception '0934 D2: a teacher sees everyone''s exam pay';
  exception when others then if sqlerrm like '0934%' then raise; end if; end;
  perform pg_temp.as_u(upay);
  if not ((hr.my_context(h) ->> 'exam_pay')::boolean) then raise exception '0934 D3: context has no exam pay'; end if;
  begin perform hr.exam_pay_save(h, 'payroll', '{"invigilation": "abc"}'::jsonb); raise exception '0934 D4: bad rate saved';
  exception when others then if sqlerrm like '0934%' then raise; end if; end;
  perform hr.exam_pay_save(h, 'payroll', '{"invigilation": "300", "chief": "500", "evaluation": "20", "paper_setting": "1000", "moderation": "400"}'::jsonb);
  begin perform hr.exam_pay_approve(h, i3); raise exception '0934 D5: unmatched approved';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%not matched%' then raise exception '0934 D5: %', sqlerrm; end if; end;
  begin perform hr.exam_pay_approve(h, i4); raise exception '0934 D6: own pay approved';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%your own%' then raise exception '0934 D6: %', sqlerrm; end if; end;
  begin perform hr.exam_pay_approve(h, isq); raise exception '0934 D7: no rate approved';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%Set the rate%' then raise exception '0934 D7: %', sqlerrm; end if; end;
  n := hr.exam_pay_approve(h, i1);
  if n <> 3 then raise exception '0934 D8: approved %', n; end if;
  perform pg_temp.sup();
  v_m := hr._exam_pay_month(h);
  if (select count(*) from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id and c.code = 'EXAM_PAY'
       where o.org_id = h and o.employee_id = e1 and o.month = v_m) <> 3
     or (select sum(o.amount) from hr.one_time_pay o where o.org_id = h and o.employee_id = e1) <> 1500 then
    raise exception '0934 D9: payroll one-time pay %', (select jsonb_agg(row_to_json(o)) from hr.one_time_pay o where o.org_id = h); end if;

  -- E. the teacher sees own duties and pay (pending ones without amounts)
  perform pg_temp.as_u(uteach);
  select count(*) into n from hr.my_exam_pay(h) x;
  if n <> 3 or (select sum(x.amount) from hr.my_exam_pay(h) x) <> 1500 or exists (select 1 from hr.my_exam_pay(h) x where x.state <> 'approved') then
    raise exception '0934 E1: my exam pay %', (select jsonb_agg(row_to_json(x)) from hr.my_exam_pay(h) x); end if;

  -- F. in a payroll run: shows "in payroll", then paid; undo refused once the run is submitted
  perform pg_temp.sup();
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, v_m, v_m, (v_m + interval '1 month - 1 day')::date, 'calculated') returning id into v_run;
  update hr.one_time_pay set run_id = v_run where org_id = h and employee_id = e1;
  perform pg_temp.as_u(upay);
  if exists (select 1 from hr.exam_pay_items(h, b) x where x.employee_id = e1 and x.state <> 'in_payroll') then raise exception '0934 F1: not in payroll'; end if;
  perform pg_temp.sup();
  update hr.payroll_run set status = 'submitted' where id = v_run;
  perform pg_temp.as_u(upay);
  begin perform hr.exam_pay_unapprove(h, i1); raise exception '0934 F2: undone inside a submitted run';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%submitted or approved payroll run%' then raise exception '0934 F2: %', sqlerrm; end if; end;
  perform pg_temp.sup();
  update hr.payroll_run set status = 'calculated' where id = v_run;
  update hr.one_time_pay set run_id = null where run_id = v_run;
  perform set_config('hr.payroll_calc', '', true);

  -- G. the exam cell sends again after a late change: approved lines keep their count and show the new one; undo takes it
  insert into exam.exam_duty (school_id, session_id, exam_date, starts_at, room_id, staff_id, role) values (sc, ses, v_today - 3, '09:00', room, s1, 'invigilator');
  perform pg_temp.as_u(ucoe);
  perform public.exam_duties_send_hr(ses);
  perform pg_temp.sup();
  perform core.link_dispatch(200);
  select * into r from hr.exam_pay_item where batch_id = b and staff_ref = s1 and duty_type = 'invigilation';
  if r.qty <> 2 or r.latest_qty <> 3 or r.status <> 'approved' then raise exception '0934 G1: %', row_to_json(r); end if;
  perform pg_temp.as_u(upay);
  n := hr.exam_pay_unapprove(h, array[r.id]);
  perform pg_temp.sup();
  select * into r from hr.exam_pay_item where id = r.id;
  if n <> 1 or r.status <> 'pending' or r.qty <> 3 or r.one_time_id is not null then raise exception '0934 G2: %', row_to_json(r); end if;
  if (select count(*) from hr.one_time_pay where org_id = h and employee_id = e1) <> 2 then raise exception '0934 G3: one-time pay not removed'; end if;

  -- H. separate payout: the HR Head approves; the clerk cannot record a payout holding own pay; Finance posts it
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'hr_finance_payroll', true);
  ih := array(select id from hr.exam_pay_item where batch_id = b and staff_ref in (s1, s2, s4) and status = 'pending');
  perform pg_temp.as_u(uhead);
  perform hr.exam_pay_save(h, 'separate', '{"invigilation": "300", "chief": "500", "evaluation": "20", "paper_setting": "1000", "moderation": "400", "squad": "250"}'::jsonb);
  n := hr.exam_pay_approve(h, ih);
  if n <> 5 then raise exception '0934 H1: approved %', n; end if;   -- Asha invigilation (3), Bala squad/evaluation/paper setting, the clerk
  perform pg_temp.as_u(upay);
  begin perform hr.exam_pay_mark_paid(h, b, v_today, 'NEFT-1'); raise exception '0934 H2: own pay in payout recorded';
  exception when others then if sqlerrm like '0934%' then raise; end if; if sqlerrm not like '%Your own exam pay%' then raise exception '0934 H2: %', sqlerrm; end if; end;
  perform pg_temp.as_u(uhead);
  begin perform hr.exam_pay_mark_paid(h, b, v_today + 3, 'NEFT-1'); raise exception '0934 H3: future payout';
  exception when others then if sqlerrm like '0934%' then raise; end if; end;
  v_po := hr.exam_pay_mark_paid(h, b, v_today, 'NEFT-1');
  perform pg_temp.sup();
  -- separate: Asha 3 x 300 = 900; Bala squad 250 + script 20 + paper 1000 = 1270; clerk 300 -> 2470 (Asha's chief and moderation stay in payroll)
  if (select amount from hr.exam_payout where id = v_po) <> 2470 then raise exception '0934 H4: payout %', (select row_to_json(p) from hr.exam_payout p where id = v_po); end if;
  perform core.link_dispatch(200);
  select * into r from core.link_fin_voucher where org_id = f and source_kind = 'exam_payout' and source_id = v_po::text;
  if r.id is null or r.state <> 'posted' or r.amount <> 2470 then
    raise exception '0934 H5: Finance %', coalesce(row_to_json(r)::text, (select last_error from core.link_event where account_id = a and kind = 'hr.exam_payout_paid')); end if;
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'exam_payout') <> 1 then raise exception '0934 H6: posted twice'; end if;
  perform pg_temp.as_u(uteach);
  if (select count(*) from hr.my_exam_pay(h) x where x.state = 'paid' and x.paid_on = v_today) <> 1 then
    raise exception '0934 H7: teacher view %', (select jsonb_agg(row_to_json(x)) from hr.my_exam_pay(h) x); end if;

  -- I. CampusTwin sees HR's progress as counts only
  perform pg_temp.as_u(ucoe);
  j := public.exam_duties_hr_status(ses);
  if (j #>> '{hr,people}')::int <> 4 or (j ->> 'sends')::int <> 2 or j::text ~ 'amount' then raise exception '0934 I1: %', j; end if;
  perform pg_temp.sup();
  raise notice '0934 all checks passed';
end $t$;
