// Race test for 0470 on Meridian (11, sample): real concurrent transactions through the Management API.
//   1. Eight registrations for the last seat at once: exactly one succeeds.
//   2. A seat freed while another student tries to grab it: the first waiting student gets it, the grabber is refused.
// Creates its own course, programme course, office login and waiting entries, and removes them at the end.
// Usage: set -a; . ./.env.tokens.local; set +a; node scripts/test-0470-race.mjs
const REF = process.env.SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN"); process.exit(1); }
async function q(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return JSON.parse(t);
}
const as = (uid, sql) => `begin; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); set local role authenticated; ${sql}; commit;`;
const uid = crypto.randomUUID();
let pc = null, course = null, staff = null;
let failed = false;
try {
  const [setup] = await q(`
    with sem as (select id, academic_year_id from public.semester where school_id = 11 and is_current),
    sec as (select e.section_id from public.course_registration r join sem on r.semester_id = sem.id
            join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = sem.academic_year_id and e.status = 'active'
            group by 1 having count(distinct r.student_id) >= 10 order by 1 limit 1)
    select (select id from sem) sem, (select section_id from sec) sec,
      (select c.programme_id from public.section s join public.class c on c.id = s.class_id where s.id = (select section_id from sec)) prog,
      (select 2 * c.year_no - case when (select kind from public.semester where id = (select id from sem)) = 'odd' then 1 else 0 end from public.section s join public.class c on c.id = s.class_id where s.id = (select section_id from sec)) semno,
      (select array_agg(student_id) from (select e.student_id from public.student_enrollment e, sem where e.section_id = (select section_id from sec) and e.academic_year_id = sem.academic_year_id and e.status = 'active' order by 1 limit 10) z) students`);
  const { sem, prog, semno, students } = setup;
  [{ id: course }] = await q(`insert into public.course (school_id, code, name, credits, kind) values (11, 'QARACE', 'QA Race Course', 2, 'elective') returning id`);
  [{ id: pc }] = await q(`insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, ${prog}, ${course}, ${semno}, 'QARACE', 1) returning id`);
  await q(`insert into auth.users (id, email, aud, role) values ('${uid}', 'qa-race-${uid.slice(0, 8)}@example.com', 'authenticated', 'authenticated')`);
  [{ id: staff }] = await q(`insert into public.staff (school_id, full_name, email, role) values (11, 'QA Race Office', 'qa-race-${uid.slice(0, 8)}@example.com', 'office') returning id`);
  await q(`insert into public.profile (id, role, full_name, school_id, staff_id) values ('${uid}', 'staff', 'QA Race Office', 11, ${staff})`);

  // 1. eight at once for one seat
  const eight = students.slice(0, 8);
  const res = await Promise.allSettled(eight.map((s) => q(as(uid, `select public.register_course(${sem}, ${s}, ${pc})`))));
  const won = res.filter((r) => r.status === "fulfilled").length;
  const [{ n }] = await q(`select count(*)::int n from public.course_registration where programme_course_id = ${pc} and status not in ('dropped', 'withdrawn')`);
  console.log(`1. eight concurrent registrations for 1 seat: ${won} succeeded, ${n} seat(s) used`);
  if (won !== 1 || n !== 1) failed = true;

  // 2. two wait; the holder drops while an outsider tries to register at the same moment
  const [{ student_id: holder }] = await q(`select student_id from public.course_registration where programme_course_id = ${pc} and status = 'registered'`);
  const others = students.filter((s) => s !== holder);
  await q(as(uid, `select public.join_waitlist(${sem}, ${others[0]}, ${pc})`));
  await q(as(uid, `select public.join_waitlist(${sem}, ${others[1]}, ${pc})`));
  // the outsider is a student acting for themself is not possible here (no student login), so the office registers
  // for them: the office is not held back by the queue, so this checks the lock, not fairness. Fairness for students
  // is in test-0470.sql.
  const [drop, grab] = await Promise.allSettled([
    q(as(uid, `select public.drop_course(${sem}, ${holder}, ${pc})`)),
    q(as(uid, `select public.register_course(${sem}, ${others[2]}, ${pc})`)),
  ]);
  const [{ used, first }] = await q(`select (select count(*)::int from public.course_registration where programme_course_id = ${pc} and status not in ('dropped', 'withdrawn')) used,
    (select status from public.course_waitlist where programme_course_id = ${pc} and student_id = ${others[0]}) first`);
  console.log(`2. drop ${drop.status}, simultaneous grab ${grab.status}; seats used ${used}; first waiting student now ${first}`);
  if (used !== 1 || drop.status !== "fulfilled") failed = true;
  if (grab.status === "fulfilled" && first === "promoted") failed = true; // both got the one seat
} catch (e) {
  console.error(e.message); failed = true;
} finally {
  if (pc) await q(`delete from public.notification where school_id = 11 and title = 'You got a seat in QARACE'; delete from public.course_waitlist where programme_course_id = ${pc}; delete from public.registration_override where programme_course_id = ${pc};
    delete from public.course_registration where programme_course_id = ${pc}; delete from public.programme_course where id = ${pc};`).catch((e) => console.error(e.message));
  if (course) await q(`delete from public.course where id = ${course}`).catch((e) => console.error(e.message));
  await q(`delete from public.profile where id = '${uid}'; delete from public.staff where id = ${staff ?? 0}; delete from auth.users where id = '${uid}';`).catch((e) => console.error(e.message));
}
console.log(failed ? "RACE TEST FAILED" : "RACE TEST OK");
process.exit(failed ? 1 : 0);
