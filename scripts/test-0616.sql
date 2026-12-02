-- Self-test for 0616 (links on the student status contract: graduation withdrawn, convocation-only for colleges, Placement
-- leavers / suspended / returned / no longer final year, held results). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_alum uuid; v_plc uuid; a bigint; b bigint; p bigint; v_m bigint; v_ps bigint; v_sem bigint; v_term smallint; n int; t text;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_alum from alum.demo_site limit 1;
  select x into v_plc from core.account_orgs(v_acc, 'placement') x limit 1;
  if core.account_of_org(v_alum) <> v_acc or v_plc is null then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from core.link_setting where account_id = v_acc and link_key in ('campustwin_alumni_graduates', 'campustwin_placement_students');
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_alumni_graduates', true), (v_acc, 'campustwin_placement_students', true);

  -- ---------------------------------------------------------- Alumni
  -- a: on a convocation roll, degree conferred; b: marked alumni with no convocation (college) -> not sent by default
  select e.student_id into a from acad.convocation_entry e join public.student s on s.id = e.student_id
   where e.school_id = 14 and s.status in ('active', 'completed_pending', 'suspended') order by e.id limit 1;
  select s.id into b from public.student s where s.school_id = 14 and s.status = 'active'
     and not exists (select 1 from acad.convocation_entry e where e.student_id = s.id) order by s.id limit 1;
  if a is null or b is null then raise exception 'SETUP: no convocation student'; end if;
  update acad.convocation_entry set graduated_at = now() where student_id = a;
  update public.student set status = 'alumni', left_on = current_date where id in (a, b);
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if not exists (select 1 from alum.member where org_id = v_alum and source_product = 'campustwin' and source_ref = a::text and status = 'pending') then raise exception 'FAIL: conferred graduate not sent'; end if;
  if exists (select 1 from alum.member where org_id = v_alum and source_product = 'campustwin' and source_ref = b::text) then raise exception 'FAIL: college alumni without convocation sent'; end if;
  -- the office verifies a; then the graduation is undone in CampusTwin
  perform set_config('alum.trusted', 'on', true);
  update alum.member set status = 'verified', verified_via = 'office' where org_id = v_alum and source_ref = a::text returning id into v_m;
  perform set_config('alum.trusted', 'off', true);
  update public.student set status = 'active' where id = a;
  if not exists (select 1 from public.student_exit where student_id = a and from_status = 'alumni') then raise exception 'SETUP: no student_exit row'; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status from alum.member where id = v_m) <> 'pending' then raise exception 'FAIL: withdrawn graduate still verified'; end if;
  if not exists (select 1 from alum.verification_log where member_id = v_m and decision = 'pending' and reason like 'Graduation withdrawn in CampusTwin%') then raise exception 'FAIL: no log line'; end if;
  -- "any": the college's non-convocation alumni are sent
  update core.link_setting set settings = '{"college_source": "any"}' where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
  perform core.link_students_emit(14, array[b], 'students.graduated', 'qa');
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if not exists (select 1 from alum.member where org_id = v_alum and source_ref = b::text) then raise exception 'FAIL: college_source any'; end if;

  -- ---------------------------------------------------------- Placement
  select x into p from public.link_placement_eligible(15, '{}'::jsonb) x order by x limit 1;
  if p is null then raise exception 'SETUP: no eligible student'; end if;
  -- two published terms for them
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs, published_at)
  select 15, sm.id, p, row_number() over (order by sm.starts_on)::smallint, 20, 20, 8.1, 8.1, 0, now()
    from (select * from public.semester where school_id = 15 order by starts_on limit 2) sm
  on conflict (semester_id, student_id) do update set published_at = now(), withheld_reason = null;
  perform core.link_students_emit(15, array[p], 'students.changed', 'qa');
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  select id into v_ps from plc.student where org_id = v_plc and source_product = 'campustwin' and source_ref = p::text;
  if v_ps is null or (select status from plc.student where id = v_ps) <> 'active' then raise exception 'FAIL: not in Placement'; end if;
  if not exists (select 1 from plc.academic_term where student_id = v_ps) then raise exception 'SETUP: no terms'; end if;
  -- a held result: the term leaves Placement
  select r.semester_id, r.semester_no into v_sem, v_term from exam.semester_result r where r.student_id = p and r.published_at is not null and r.withheld_reason is null order by r.semester_no desc limit 1;
  update exam.semester_result set withheld_reason = 'QA hold' where student_id = p and semester_id = v_sem;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if exists (select 1 from plc.academic_term where student_id = v_ps and term = v_term) then raise exception 'FAIL: held term still in Placement'; end if;
  -- a term the Placement office typed in (not in CampusTwin) is kept
  insert into plc.academic_term (org_id, student_id, term, label, sgpa, credits, backlogs) values (v_plc, v_ps, 13, 'QA diploma', 7, 20, 0);
  perform core.link_students_emit(15, array[p], 'students.changed', 'qa-keep');
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if not exists (select 1 from plc.academic_term where student_id = v_ps and term = 13) then raise exception 'FAIL: office term removed'; end if;
  -- dropout -> opted out (left); returned -> active; suspended -> opted out; back -> active
  update public.student set status = 'discontinued', left_on = current_date where id = p;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  select status || '/' || status_reason into t from plc.student where id = v_ps;
  if t <> 'left/Left the institution (CampusTwin)' then raise exception 'FAIL: dropout %', t; end if;   -- 0664/0617: Placement's own "left" status
  update public.student set status = 'active' where id = p;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status from plc.student where id = v_ps) <> 'active' then raise exception 'FAIL: returned not active'; end if;
  update public.student set status = 'suspended', suspended_from = current_date, suspended_until = current_date + 7 where id = p;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status_reason from plc.student where id = v_ps) <> 'Suspended (CampusTwin)' then raise exception 'FAIL: suspended'; end if;
  update public.student set status = 'active', suspended_from = null, suspended_until = null where id = p;
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status from plc.student where id = v_ps) <> 'active' then raise exception 'FAIL: suspension end'; end if;
  -- a student who opted out themselves is never re-activated by the link
  perform plc._d_set_student_status(v_plc, v_ps, 'opted_out', 'Opted out by the student');
  perform core.link_students_emit(15, array[p], 'students.changed', 'qa2');
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status from plc.student where id = v_ps) <> 'active' then null; else raise exception 'FAIL: own opt-out undone'; end if;
  perform plc._d_set_student_status(v_plc, v_ps, 'active', 'QA');
  -- no longer eligible (programme list excludes them): the nightly sync re-checks linked students
  update core.link_setting set settings = '{"programmes": [-1]}' where account_id = v_acc and link_key = 'campustwin_placement_students';
  perform core.link_placement_send(v_acc);
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status_reason from plc.student where id = v_ps) <> 'No longer in the final year (CampusTwin)' then raise exception 'FAIL: not eligible %', (select status_reason from plc.student where id = v_ps); end if;

  -- 0617: after the year rolls over (no current-year enrolment) a final-year student is left as they are
  perform plc._d_set_student_status(v_plc, v_ps, 'active', 'QA');
  update core.link_setting set settings = '{}' where account_id = v_acc and link_key = 'campustwin_placement_students';
  delete from public.student_enrollment where student_id = p and academic_year_id = (select id from public.academic_year where school_id = 15 and is_current);
  perform core.link_placement_send(v_acc);
  perform core.link_dispatch(200); perform core.link_dispatch(200);  -- twice: one run stops after 5 s
  if (select status from plc.student where id = v_ps) <> 'active' then raise exception 'FAIL: roll-over opted out %', (select status_reason from plc.student where id = v_ps); end if;
  if has_function_privilege('authenticated', 'alum.link_ct_graduation_withdrawn(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0616 OK';
end $$;
