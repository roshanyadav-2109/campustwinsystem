// Demo data for online tests and exams with proctoring (0500-0502), on the sample college Westbridge North and the
// demo school snm. Safe to re-run (removes its own demo rows first). Remove with --remove.
//   Westbridge North (college):
//     * question bank of Operating Systems (subject 93): 8 questions in two topics
//     * "Demo: OS unit test (proctored)" - open 14 days, proctored, full screen, pools (3 of 5 from "Unit 1"), long and
//       file answers, results held; the demo student can take it; the demo invigilator watches it
//     * "Demo: OS quiz (finished)" - closed, with the demo student's submitted attempt and its proctoring log (second
//       device, left full screen, paste, network change) so the invigilator's live view and flags have content
//     * an exam-cell online exam: session "Demo online end-semester", one paper of section 151's class, made by
//       create_online_exam's rules (proctored, results held, entry closes 15 minutes after the start), open 14 days
//   Demo school snm:
//     * "Demo: online class test" for the demo student's section (instant results, not proctored, a long answer)
// Usage (repo root): node scripts/demo-online-exam.mjs [--remove]
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const sql = async (query) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 1500));
  return JSON.parse(t);
};

const REMOVE = `
delete from public.test_paper where title like 'Demo: %' and school_id in (select id from public.school where slug in ('westbridge-north', 'snm'));
delete from public.test_paper where exam_paper_id in (select p.id from public.exam_paper p join public.exam_session s on s.id = p.session_id where s.name = 'Demo online end-semester');
delete from public.assessment where exam_paper_id in (select p.id from public.exam_paper p join public.exam_session s on s.id = p.session_id where s.name = 'Demo online end-semester');
delete from public.exam_paper where session_id in (select id from public.exam_session where name = 'Demo online end-semester');
delete from public.exam_session where name = 'Demo online end-semester';
delete from public.test_bank_question where topic like 'Demo %';
`;

const ADD = `
do $$
declare wb bigint := (select id from public.school where slug = 'westbridge-north'); sn bigint := (select id from public.school where slug = 'snm');
  wy bigint; sy bigint; prof bigint := (select p.staff_id from public.profile p join auth.users u on u.id = p.id where u.email = 'professor@westbridge.kv.demo');
  coe bigint := (select p.staff_id from public.profile p join auth.users u on u.id = p.id where u.email = 'coe@westbridge.kv.demo');
  inv bigint := (select p.staff_id from public.profile p join auth.users u on u.id = p.id where u.email = 'invigilator@westbridge.kv.demo');
  stu bigint := (select p.student_id from public.profile p join auth.users u on u.id = p.id where u.email = 'student@westbridge.kv.demo');
  sstu bigint := (select p.student_id from public.profile p join auth.users u on u.id = p.id where u.email = 'student@kv.demo');
  v_t bigint; v_q bigint; v_a bigint; v_sess bigint; v_paper bigint; v_sec bigint; v_sub bigint; v_staff bigint; v_ids bigint[];
begin
  perform set_config('audit.quiet', 'on', true);
  select id into wy from public.academic_year where school_id = wb and is_current;
  select id into sy from public.academic_year where school_id = sn and is_current;
  -- bank
  insert into public.test_bank_question (school_id, subject_id, topic, difficulty, kind, prompt, options, answer, marks, negative, created_by) values
    (wb, 93, 'Demo Unit 1', 'easy', 'single', 'Which of these is NOT a process state?', '["Ready","Running","Blocked","Compiled"]', '3', 1, 0.25, prof),
    (wb, 93, 'Demo Unit 1', 'medium', 'single', 'A context switch saves the state of the running process in its…', '["Page table","Process control block","TLB","Stack segment only"]', '1', 1, 0.25, prof),
    (wb, 93, 'Demo Unit 1', 'medium', 'multi', 'Which are scheduling algorithms?', '["Round robin","SJF","LRU","Priority"]', '[0,1,3]', 2, 0, prof),
    (wb, 93, 'Demo Unit 1', 'easy', 'truefalse', 'A thread shares its address space with other threads of the same process.', '[]', 'true', 1, 0, prof),
    (wb, 93, 'Demo Unit 1', 'hard', 'number', 'Average waiting time (ms) for FCFS with bursts 24, 3, 3 arriving together?', '[]', '{"value": 17, "tolerance": 0}', 2, 0, prof),
    (wb, 93, 'Demo Unit 2', 'medium', 'single', 'Belady''s anomaly can occur with…', '["LRU","Optimal","FIFO","LFU"]', '2', 1, 0.25, prof),
    (wb, 93, 'Demo Unit 2', 'hard', 'long', 'Explain thrashing and two ways an operating system can prevent it.', '[]', null, 5, 0, prof),
    (wb, 93, 'Demo Unit 2', 'medium', 'file', 'Draw the Gantt chart for the given round-robin schedule (quantum 4) and upload a photo of it.', '[]', null, 4, 0, prof);

  -- the open proctored test: questions copied from the bank (Unit 1 in a pool of 3)
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by,
    shuffle_options, published, proctor, require_fullscreen, results_mode, pool_picks, susp_review, susp_high)
  values (wb, wy, 93, array(select a.section_id from public.teacher_allotment a where a.staff_id = prof and a.subject_id = 93 and a.academic_year_id = wy), 'Demo: OS unit test (proctored)',
    'Proctored without a camera. Answer every question; the long and file answers are marked by your faculty.', now() - interval '5 minutes', now() + interval '14 days', 45, 1, true, 'never', prof,
    true, true, true, true, 'manual', '{"Unit 1": 3}', 10, 25) returning id into v_t;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, pool, bank_id)
  select wb, v_t, row_number() over (order by b.id), b.kind, b.prompt, b.options, b.answer, b.marks, b.negative, case when b.topic = 'Demo Unit 1' then 'Unit 1' end, b.id
  from public.test_bank_question b where b.school_id = wb and b.topic in ('Demo Unit 1', 'Demo Unit 2');
  insert into public.test_invigilator (school_id, test_id, staff_id) values (wb, v_t, inv) on conflict do nothing;

  -- the finished quiz with a flagged attempt
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by, published, proctor, require_fullscreen, results_mode)
  values (wb, wy, 93, array[151], 'Demo: OS quiz (finished)', now() - interval '2 days', now() - interval '2 days' + interval '1 hour', 20, 1, false, 'after_close', prof, true, true, true, 'manual') returning id into v_q;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, bank_id)
  select wb, v_q, row_number() over (order by b.id), b.kind, b.prompt, b.options, b.answer, b.marks, b.negative, b.id from public.test_bank_question b where b.school_id = wb and b.topic = 'Demo Unit 1' and b.kind in ('single', 'truefalse');
  insert into public.test_invigilator (school_id, test_id, staff_id) values (wb, v_q, inv) on conflict do nothing;
  select array_agg(id order by seq) into v_ids from public.test_question where test_id = v_q;
  if stu is not null then
    insert into public.test_attempt (school_id, test_id, student_id, attempt_no, started_at, deadline, submitted_at, order_ids, answers, ip, device, ip_last, device_name, ack_at, last_seen)
    values (wb, v_q, stu, 1, now() - interval '2 days', now() - interval '2 days' + interval '20 minutes', now() - interval '2 days' + interval '17 minutes', v_ids,
      jsonb_build_object(v_ids[1]::text, 3, v_ids[2]::text, 1, v_ids[3]::text, true), '10.20.4.31', 'Lab PC 12 (Chrome on Windows)', '10.20.4.31', 'Lab PC 12 (Chrome on Windows)',
      now() - interval '2 days', now() - interval '2 days' + interval '17 minutes') returning id into v_a;
    insert into public.test_event (school_id, attempt_id, kind, data) values
      (wb, v_a, 'ack', '{}'), (wb, v_a, 'admit', '{"ip": "10.20.4.31", "device": "Lab PC 12 (Chrome on Windows)"}'), (wb, v_a, 'start', '{}'),
      (wb, v_a, 'fullscreen_exit', '{"q": 2}'), (wb, v_a, 'fullscreen_enter', '{}'), (wb, v_a, 'paste', '{"q": 2}'), (wb, v_a, 'blur', '{"q": 3}'),
      (wb, v_a, 'second_device', '{"from": "Lab PC 12 (Chrome on Windows)", "to": "My phone (Chrome on Android)", "ip": "49.36.12.8"}'),
      (wb, v_a, 'ip_change', '{"from": "10.20.4.31", "to": "49.36.12.8"}'), (wb, v_a, 'submit', '{}');
    update public.test_attempt set takeovers = 1, device_name = 'My phone (Chrome on Android)', device = 'My phone (Chrome on Android)', ip_last = '49.36.12.8', ip = '49.36.12.8' where id = v_a;
    perform app.mark_attempt(v_a);
  end if;

  -- exam-cell online exam
  select id into v_sec from public.section where id = 151;
  insert into public.exam_session (school_id, academic_year_id, name, term, assessment_type_id)
  values (wb, wy, 'Demo online end-semester', 1, (select id from public.assessment_type where school_id = wb and code = 'annual' limit 1)) returning id into v_sess;
  insert into public.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (wb, v_sess, (select class_id from public.section where id = 151), 93, (now() at time zone 'Asia/Kolkata')::date, '09:00', '12:00', 50) returning id into v_paper;
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by,
    shuffle_options, exam_paper_id, proctor, require_fullscreen, results_mode, late_minutes, published)
  values (wb, wy, 93, array(select x.id from public.section x where x.class_id = (select class_id from public.section where id = 151) order by x.name), 'Demo online end-semester: Operating Systems',
    'Online examination. Answers are saved as you go; the exam is submitted by itself when the time is up. (Demo: open for 14 days, entry not limited.)', now() - interval '5 minutes', now() + interval '14 days', 90, 1, true, 'never', coe,
    true, v_paper, true, true, 'manual', null, true) returning id into v_t;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, bank_id)
  select wb, v_t, row_number() over (order by b.id), b.kind, b.prompt, b.options, b.answer, b.marks * 2, b.negative, b.id from public.test_bank_question b where b.school_id = wb and b.topic in ('Demo Unit 1', 'Demo Unit 2') and b.kind <> 'file';
  insert into public.test_invigilator (school_id, test_id, staff_id) values (wb, v_t, inv) on conflict do nothing;

  -- the demo school: a class test for the demo student's section
  select e.section_id into v_sec from public.student_enrollment e where e.student_id = sstu and e.academic_year_id = sy and e.status = 'active' limit 1;
  select a.subject_id, a.staff_id into v_sub, v_staff from public.teacher_allotment a where a.section_id = v_sec and a.academic_year_id = sy and a.subject_id is not null order by a.subject_id limit 1;
  if v_sub is not null then
    insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by, published, results_mode, pass_marks)
    values (sn, sy, v_sub, array[v_sec], 'Demo: online class test', 'Answer all questions. Your score shows when you submit; your teacher marks the long answer.', now() - interval '5 minutes', now() + interval '14 days', 20, 1, true, 'after_close', v_staff, true, 'instant', 3)
    returning id into v_t;
    insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative) values
      (sn, v_t, 1, 'single', 'Which planet is closest to the Sun?', '["Venus","Mercury","Earth","Mars"]', '1', 1, 0),
      (sn, v_t, 2, 'truefalse', 'Water boils at 100 °C at sea level.', '[]', 'true', 1, 0),
      (sn, v_t, 3, 'number', 'How many sides does a hexagon have?', '[]', '{"value": 6, "tolerance": 0}', 1, 0),
      (sn, v_t, 4, 'long', 'Write a short paragraph about your favourite season and why.', '[]', null, 3, 0);
  end if;
end $$;`;

await sql(REMOVE);
if (process.argv.includes("--remove")) { console.log("Removed the online exam demo."); process.exit(0); }
await sql(ADD);
const r = await sql(`select string_agg(title || ' (' || id || ')', '; ' order by id) t from public.test_paper where title like 'Demo%' and school_id in (select id from public.school where slug in ('westbridge-north', 'snm'))`);
console.log("Online exam demo added:", r[0]?.t);
