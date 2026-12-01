// Demo data for CBCS registration depth (0470) at the sample Westbridge University, North Campus (school 14):
//   a professional-elective group for B.Tech CSE semester 1 (one course with 2 seats and a waiting list, one
//   unlimited, one with a prerequisite and a minimum grade), an open elective from ECE offered to CSE with its own
//   seats, timetable slots that clash, add/drop dates, pay to confirm (Rs 500 a credit), an office override with its
//   reason, and SWAYAM / NPTEL credits for the demo student (student@westbridge.kv.demo, student 3736).
// Idempotent (run again any time). Undo: node scripts/demo-cbcs.mjs --remove
// Usage: set -a; . ./.env.tokens.local; set +a; node scripts/demo-cbcs.mjs
const REF = process.env.SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN (.env.tokens.local)"); process.exit(1); }
async function q(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return JSON.parse(t);
}
const SCHOOL = 14, STUDENT = 3736;

const REMOVE = `
begin;
delete from public.notification where school_id = ${SCHOOL} and (dedupe_key like 'cbcs-%');
delete from public.course_waitlist w using public.programme_course pc join public.course c on c.id = pc.course_id
 where w.programme_course_id = pc.id and c.school_id = ${SCHOOL} and c.code like 'CB%';
delete from public.registration_override o using public.programme_course pc join public.course c on c.id = pc.course_id
 where o.programme_course_id = pc.id and c.school_id = ${SCHOOL} and c.code like 'CB%';
delete from public.prerequisite_waiver w using public.course c where w.course_id = c.id and c.school_id = ${SCHOOL} and w.reason like 'Demo:%';
update public.fee_invoice set status = 'cancelled' where school_id = ${SCHOOL} and title like 'Course registration: CB%' and coalesce(paid_amount, 0) = 0;
delete from public.course_registration r using public.programme_course pc join public.course c on c.id = pc.course_id
 where r.programme_course_id = pc.id and c.school_id = ${SCHOOL} and c.code like 'CB%';
delete from public.fee_invoice where school_id = ${SCHOOL} and title like 'Course registration: CB%' and coalesce(paid_amount, 0) = 0;
delete from public.timetable_slot t using public.subject sb where t.subject_id = sb.id and sb.school_id = ${SCHOOL} and sb.code like 'CB%';
delete from public.subject where school_id = ${SCHOOL} and code like 'CB%';
delete from public.timetable_period p where p.school_id = ${SCHOOL} and p.label like '% (demo)' and not exists (select 1 from public.timetable_slot t where t.school_id = p.school_id and t.period_no = p.period_no);
delete from public.course_prerequisite p using public.course c where p.course_id = c.id and c.school_id = ${SCHOOL} and c.code like 'CB%';
delete from public.programme_course pc using public.course c where pc.course_id = c.id and c.school_id = ${SCHOOL} and c.code like 'CB%';
delete from public.course where school_id = ${SCHOOL} and code like 'CB%';
delete from public.external_credit where school_id = ${SCHOOL} and student_id = ${STUDENT} and provider like '% (demo)';
update public.school set cbcs_clash_mode = 'off', cbcs_pay_to_confirm = false, cbcs_fee_per_credit = null, cbcs_oe_other_dept = false where id = ${SCHOOL};
update public.semester set add_drop_opens = null, add_drop_until = null where school_id = ${SCHOOL} and is_current;
commit;`;

const ADD = `
begin;
do $$ declare v_sem bigint; v_year bigint; v_sec bigint; v_prog bigint := 1; v_ece bigint := 4; c1 bigint; c2 bigint; c3 bigint; c4 bigint; p1 bigint; p2 bigint; p3 bigint; p4 bigint; p4e bigint;
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; sb2 bigint; sb4 bigint; v_off bigint;
begin
  select id, academic_year_id into v_sem, v_year from public.semester where school_id = ${SCHOOL} and is_current;
  select section_id into v_sec from public.student_enrollment where student_id = ${STUDENT} and academic_year_id = v_year and status = 'active';
  -- rules: warn on clashes, pay to confirm at Rs 500 a credit (7 days), open electives from other departments only
  update public.school set cbcs_clash_mode = 'warn', cbcs_pay_to_confirm = true, cbcs_fee_per_credit = 500, cbcs_pay_days = 7, cbcs_oe_other_dept = true where id = ${SCHOOL};
  update public.semester set add_drop_opens = (now() at time zone 'Asia/Kolkata')::date - 2, add_drop_until = (now() at time zone 'Asia/Kolkata')::date + 12 where id = v_sem;

  insert into public.course (school_id, department_id, code, name, kind, credits) values (${SCHOOL}, 2, 'CBE101', 'Data Visualisation', 'elective', 3) returning id into c1;
  insert into public.course (school_id, department_id, code, name, kind, credits) values (${SCHOOL}, 2, 'CBE102', 'Cloud Computing Foundations', 'elective', 3) returning id into c2;
  insert into public.course (school_id, department_id, code, name, kind, credits) values (${SCHOOL}, 2, 'CBE103', 'Machine Learning Basics', 'elective', 3) returning id into c3;
  insert into public.course (school_id, department_id, code, name, kind, credits) values (${SCHOOL}, 5, 'CBO201', 'Internet of Things Lab', 'elective', 2) returning id into c4;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (${SCHOOL}, v_prog, c1, 1, 'Professional elective', 2) returning id into p1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (${SCHOOL}, v_prog, c2, 1, 'Professional elective', null) returning id into p2;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (${SCHOOL}, v_prog, c3, 1, 'Professional elective', null) returning id into p3;
  -- open elective: an ECE course offered to CSE (and run in ECE) with seats per programme
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit, open_elective) values (${SCHOOL}, v_prog, c4, 1, 'Open elective', 30, true) returning id into p4;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit, open_elective) values (${SCHOOL}, v_ece, c4, 1, 'Open elective', 20, true) returning id into p4e;
  insert into public.course_prerequisite (school_id, course_id, needs_course_id, kind, min_point) values (${SCHOOL}, c3, 1, 'passed', 6);

  -- four classmates of the demo student
  select (array_agg(x))[1], (array_agg(x))[2], (array_agg(x))[3], (array_agg(x))[4] into s1, s2, s3, s4
    from (select student_id x from public.student_enrollment where section_id = v_sec and academic_year_id = v_year and status = 'active' and student_id <> ${STUDENT} order by student_id limit 4) z;
  -- Data Visualisation is full (2 of 2); one classmate and the demo student wait (places 1 and 2)
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (${SCHOOL}, v_sem, s1, p1, 'registered'), (${SCHOOL}, v_sem, s2, p1, 'registered');
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (${SCHOOL}, v_sem, s3, p2, 'registered');
  insert into public.course_waitlist (school_id, semester_id, student_id, programme_course_id, sort_key) values (${SCHOOL}, v_sem, s3, p1, extract(epoch from now()) - 3600);
  insert into public.course_waitlist (school_id, semester_id, student_id, programme_course_id, sort_key) values (${SCHOOL}, v_sem, ${STUDENT}, p1, extract(epoch from now()));
  -- the demo student holds Cloud Computing meanwhile: provisional until the Rs 1,500 bill is paid
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (${SCHOOL}, v_sem, ${STUDENT}, p2, 'registered');
  -- the office registered a classmate past the Machine Learning prerequisite, with the reason
  insert into public.prerequisite_waiver (school_id, student_id, course_id, reason) values (${SCHOOL}, s4, 1, 'Demo: lateral entry, equivalent course in diploma') on conflict do nothing;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (${SCHOOL}, v_sem, s4, p3, 'registered');
  select id into v_off from public.staff where school_id = ${SCHOOL} and role = 'office' order by id limit 1;
  insert into public.registration_override (school_id, semester_id, student_id, programme_course_id, kind, label, reason, by_staff)
  values (${SCHOOL}, v_sem, s4, p3, 'prerequisite', 'CBE103', 'Demo: lateral entry, equivalent course in diploma', v_off);

  -- timetable: Cloud Computing in the student's section, the open elective with ECE at the same hour (a clash)
  if not exists (select 1 from public.timetable_period where school_id = ${SCHOOL} and period_no = 1) then
    insert into public.timetable_period (school_id, period_no, label, start_time, end_time) values (${SCHOOL}, 1, 'Period 1 (demo)', '09:00', '09:50');
  end if;
  insert into public.subject (school_id, name, code, course_id) values (${SCHOOL}, 'Cloud Computing Foundations', 'CBE102', c2) returning id into sb2;
  insert into public.subject (school_id, name, code, course_id) values (${SCHOOL}, 'Internet of Things Lab', 'CBO201', c4) returning id into sb4;
  insert into public.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, subject_id)
  select ${SCHOOL}, v_year, v_sec, 2, 1, sb2 where not exists (select 1 from public.timetable_slot where academic_year_id = v_year and section_id = v_sec and day_of_week = 2 and period_no = 1);
  insert into public.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, subject_id)
  select ${SCHOOL}, v_year, sec.id, 2, 1, sb4 from public.section sec join public.class c on c.id = sec.class_id
   where c.programme_id = v_ece and c.school_id = ${SCHOOL}
     and not exists (select 1 from public.timetable_slot t where t.academic_year_id = v_year and t.section_id = sec.id and t.day_of_week = 2 and t.period_no = 1)
   order by sec.id limit 1;

  -- outside credits for the demo student: one approved, one waiting for the office
  insert into public.external_credit (school_id, student_id, platform, course_name, provider, course_code, credits, grade, completed_on, status, decided_by, decided_at)
  values (${SCHOOL}, ${STUDENT}, 'SWAYAM', 'Programming in Python', 'IIT Madras (demo)', 'noc26-cs01', 3, 'A', (now() at time zone 'Asia/Kolkata')::date - 60, 'approved', v_off, now() - interval '20 days'),
         (${SCHOOL}, ${STUDENT}, 'NPTEL', 'Soft Skills', 'IIT Kharagpur (demo)', 'noc26-hs12', 2, 'B', (now() at time zone 'Asia/Kolkata')::date - 10, 'pending', null, null);
end $$;
commit;`;

const remove = process.argv.includes("--remove");
await q(REMOVE);
if (!remove) await q(ADD);
const [s] = await q(`select (select count(*) from public.course where school_id = ${SCHOOL} and code like 'CB%') courses,
  (select count(*) from public.course_waitlist w join public.programme_course pc on pc.id = w.programme_course_id join public.course c on c.id = pc.course_id where c.code like 'CB%' and c.school_id = ${SCHOOL}) waiting,
  (select count(*) from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.course c on c.id = pc.course_id where c.code like 'CB%' and c.school_id = ${SCHOOL} and r.pay_state = 'provisional') provisional,
  (select count(*) from public.external_credit where school_id = ${SCHOOL} and provider like '% (demo)') credits`);
console.log(remove ? "Removed CBCS demo data:" : "CBCS demo data in place:", s);
