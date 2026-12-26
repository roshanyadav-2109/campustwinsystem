import { termName } from "@/lib/terms";
import { CourseChoices, type MyLanguage, type MySpecialisation } from "@/components/student/course-choices";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isScopedLead, isExamsDept } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { attach } from "@/lib/acad-db";
import type { PendingRow, MyCourse } from "@/components/courses/courses";
import type { MyReg, SectionCount } from "@/components/courses/semester-registration";
import { getMyChildren } from "@/lib/data/analytics";
import { RegistrationSlip } from "@/components/courses/registration-slip";
import type { CourseChanges, ChangeRules } from "@/components/courses/repeat-withdraw";
import type { MyWait, MyExternal, CreditSummary } from "@/components/courses/cbcs";
import type { MyOutside, OutsideBoardRow } from "@/components/courses/outside-courses";
import { STAFF_RULES } from "@/components/courses/how-registration-works";
import { ChoiceApprovals, ExternalCreditDesk, RegistrationDesk, RegistrationReports, WaitlistDesk, type BoardWait, type CourseCount, type DeskExternal, type ReportRow } from "@/components/lead/registration";
import { RegistrationSetup, type CbcsSettings, type OpenRow, type OutsideSetup, type WindowChange } from "@/components/lead/registration-setup";
import { Facts, PanelButton } from "@/components/student/record-list";
import { Btn, Empty, PageHead, Tabs } from "@/ui/parts";
import { StudentCourses } from "@/components/student/courses";
import { readWork } from "@/components/dashboards/student/home-data";
import { istToday } from "@/lib/clock";

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
type Tab = "approvals" | "waitlists" | "credits" | "reports" | "setup";

// Course registration for the current semester (colleges and universities).
// Students and parents get a checklist; staff get five tabs, each reading only what it shows.
export default async function CoursesPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/courses");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  const supabase = await createClient();
  const { data: sem } = await supabase.from("semester" as never).select("id, kind, starts_on, ends_on, elective_mode, electives_allotted_at").eq("is_current", true).maybeSingle();
  const s = sem as unknown as { id: number; kind: string; starts_on: string; ends_on: string; elective_mode: "choose" | "preference"; electives_allotted_at: string | null } | null;
  if (!s) return (<div><PageHead title="Courses" /><Empty art="not-set-up" icon="calendar" title="No current semester" line="Ask the office to set the semester." /></div>);
  const kindWord = termName(s.kind).replace(" semester", "");

  // parents: a child's semester registration (they may register for them); electives are the student's
  if (session?.role === "guardian") {
    const kids = await getMyChildren(), wanted = Number(one(sp.child)) || (await chosenChildCookie());
    const kid = kids.find((k) => k.id === wanted) ?? kids[0];
    const [{ data: r }, { data: ch }] = kid ? await Promise.all([
      supabase.rpc("my_semester_registration" as never, { p_student: kid.id, p_semester: s.id } as never),
      supabase.rpc("course_changes" as never, { p_student: kid.id, p_semester: s.id } as never),
    ]) : [{ data: null }, { data: null }];
    const reg = (r ?? null) as unknown as MyReg | null;
    return <StudentCourses past={[]} key={kid?.id ?? 0} title="Semester registration" parent semesterId={s.id} semesterNo={reg?.semester_no ?? null} studentId={kid?.id ?? 0} family={kids.map((k) => ({ id: k.id, name: k.full_name }))} today={istToday()}
      reg={reg} courses={[]} mode="choose" prefs={{}} allotted={false} rejected={[]} changes={(ch ?? null) as unknown as CourseChanges | null} waits={[]} outside={null} external={[]} summary={null} attendance={[]} work={null} />;
  }
  if (session?.role === "student" && session.studentId) {
    const sid = session.studentId;
    const { data: mine } = await supabase.rpc("student_semester" as never, { p_student: sid, p_semester: s.id } as never);
    const st = ((mine ?? []) as unknown as { programme_id: number; semester_no: number }[])[0];
    if (!st) return (<div><PageHead title="Courses" /><p>Your programme is not set up yet. Ask the office to add you to one.</p></div>);
    const acad = () => supabase.schema("acad" as never);
    const [pcs, regs, { data: regData }, { data: spec }, { data: lang }] = await Promise.all([
      acad().from("programme_course" as never).select("id, elective_group, seat_limit, course:course_id(id, code, name, kind, credits, shared_seat_limit)").eq("programme_id", st.programme_id).eq("semester_no", st.semester_no),
      acad().from("course_registration" as never).select("programme_course_id, status").eq("semester_id", s.id).eq("student_id", sid).neq("status", "dropped"),
      supabase.rpc("my_semester_registration" as never, { p_student: sid, p_semester: s.id } as never),
      // 1120, 1121: the student's specialisation and language
      supabase.rpc("my_specialisation" as never, { p_student: sid } as never),
      supabase.rpc("my_language" as never, { p_student: sid } as never),
    ]);
    const specialisation = (spec ?? null) as unknown as MySpecialisation | null, language = (lang ?? null) as unknown as MyLanguage | null;
    const notMine = new Set(specialisation?.not_mine ?? []);
    const semReg = (regData ?? null) as unknown as MyReg | null;
    const reg = new Map(((regs.data ?? []) as unknown as { programme_course_id: number; status: string }[]).map((r) => [r.programme_course_id, r.status]));
    const pcRows = ((pcs.data ?? []) as unknown as { id: number; elective_group: string | null; seat_limit: number | null; course: { id: number; code: string; name: string; kind: string; credits: number; shared_seat_limit: number | null } }[])
      .filter((x) => !notMine.has(x.id) || reg.has(x.id));   // courses only for another specialisation
    // the slip needs only the courses and the registration
    if (one(sp.slip) && semReg && (semReg.status === "registered" || semReg.status === "approved")) {
      const onSlip: MyCourse[] = pcRows.filter((x) => reg.get(x.id)).map((x) => ({ id: x.id, group: x.elective_group, seats: null, used: 0, status: reg.get(x.id) ?? null, code: x.course.code, name: x.course.name, kind: x.course.kind, credits: x.course.credits }));
      return <RegistrationSlip school={session.school.name} student={{ name: session.fullName, id: sid }} semester={{ kind: s.kind, starts_on: s.starts_on, ends_on: s.ends_on, no: st.semester_no }} reg={semReg} courses={onSlip} />;
    }
    const [rej, prefData, { data: used }, { data: chData }, { data: waitData }, { data: clashData }, { data: payData }, { data: extData }, { data: sumData }, { data: pq }, { data: outData }] = await Promise.all([
      acad().from("course_registration" as never).select("drop_reason, pc:programme_course_id(course:course_id(code, name))").eq("semester_id", s.id).eq("student_id", sid).eq("status", "dropped").not("drop_reason", "is", null),
      acad().from("elective_preference" as never).select("programme_course_id, elective_group, rank").eq("semester_id", s.id).eq("student_id", sid).order("rank"),
      supabase.rpc("course_seat_usage" as never, { p_semester: s.id } as never),
      supabase.rpc("course_changes" as never, { p_student: sid, p_semester: s.id } as never),
      // 0470: waiting lists, timetable clashes, fees to confirm, outside credits
      supabase.rpc("my_waitlist" as never, { p_semester: s.id, p_student: sid } as never),
      supabase.rpc("course_clashes" as never, { p_semester: s.id, p_student: sid } as never),
      supabase.rpc("my_course_payments" as never, { p_semester: s.id, p_student: sid } as never),
      acad().from("external_credit" as never).select("id, platform, course_name, provider, credits, grade, completed_on, status, note, file_key").eq("student_id", sid).order("created_at", { ascending: false }).limit(50),
      supabase.rpc("student_credit_summary" as never, { p_student: sid } as never),
      acad().from("course_prerequisite" as never).select("course_id, kind, needs:needs_course_id(code)").in("course_id", pcRows.length ? pcRows.map((x) => x.course.id) : [0]),
      // 0870: outside courses at registration (under "all compulsory" this also puts the prescribed ones on it)
      session.school.higherEd ? supabase.rpc("my_outside_courses" as never, { p_semester: s.id, p_student: sid } as never) : Promise.resolve({ data: null }),
    ]);
    const outside = (outData ?? null) as unknown as MyOutside | null;
    const prefs: Record<string, number[]> = {};
    for (const x of (prefData.data ?? []) as unknown as { programme_course_id: number; elective_group: string }[]) (prefs[x.elective_group] ??= []).push(x.programme_course_id);
    const rejected = ((rej.data ?? []) as unknown as { drop_reason: string | null; pc: { course: { code: string; name: string } } }[]).map((r) => ({ course: `${r.pc.course.code} ${r.pc.course.name}`, reason: r.drop_reason }));
    const waits = (waitData ?? []) as unknown as MyWait[];
    const waitPlace = new Map(waits.filter((w) => w.status === "waiting").map((w) => [w.programme_course_id, w.place]));
    const clashes = new Map(((clashData ?? []) as unknown as { programme_course_id: number; clashes: string }[]).map((c) => [c.programme_course_id, c.clashes]));
    const pays = new Map(((payData ?? []) as unknown as { programme_course_id: number; pay_state: string; amount: number | null; due_date: string | null; invoice_status: string | null }[])
      .map((p) => [p.programme_course_id, { state: p.pay_state, amount: p.amount, due: p.due_date, paid: p.invoice_status === "paid" }]));
    const external: MyExternal[] = ((extData ?? []) as unknown as (Omit<MyExternal, "has_file"> & { file_key: string | null })[]).map(({ file_key, ...x }) => ({ ...x, has_file: !!file_key }));
    const creditSummary: CreditSummary = ((sumData ?? []) as unknown as NonNullable<CreditSummary>[])[0] ?? null;
    const changes = (chData ?? null) as unknown as CourseChanges | null;
    // seats left: the course's shared limit across programmes when it has one, else this programme's own
    const usage = new Map(((used ?? []) as unknown as { programme_course_id: number; used: number; shared_used: number | null; shared_limit: number | null }[]).map((u) => [u.programme_course_id, u]));
    const needs = new Map<number, string[]>();
    for (const q of (pq ?? []) as unknown as { course_id: number; kind: string; needs: { code: string } | null }[]) (needs.get(q.course_id) ?? needs.set(q.course_id, []).get(q.course_id)!).push(`${q.needs?.code ?? ""} ${q.kind}`);
    const courses: MyCourse[] = pcRows.map((x) => {
      const u = usage.get(x.id);
      const left = [x.seat_limit != null ? x.seat_limit - Number(u?.used ?? 0) : null, x.course.shared_seat_limit != null ? x.course.shared_seat_limit - Number(u?.shared_used ?? 0) : null]
        .filter((v): v is number => v != null);
      const usedHere = Number(u?.used ?? 0);
      const { id: cid, code, name, kind, credits } = x.course;
      return { id: x.id, group: x.elective_group, seats: left.length ? usedHere + Math.max(Math.min(...left), 0) : null, used: usedHere, status: reg.get(x.id) ?? null, needs: needs.get(cid)?.join(", ") ?? null, code, name, kind, credits,
        clash: clashes.get(x.id) ?? null, waitPlace: waitPlace.get(x.id) ?? null, pay: pays.get(x.id) ?? null };
    });
    const mode = s.elective_mode ?? "choose";
    // attendance and work of these subjects, as on their own pages
    const [{ data: attData }, set, pastRes] = await Promise.all([supabase.rpc("course_attendance" as never, { p_section: null, p_student: sid } as never), readWork(sid).catch(() => null),
      supabase.schema("exam" as never).from("semester_result" as never).select("semester_no, credits_earned, credits_registered, published_at").eq("student_id", sid).not("sgpa", "is", null).not("semester_no", "is", null).order("published_at").limit(30)]);
    // a semester whose result came out again (a supplementary) counts once, as it stands now
    const past = [...new Map(((pastRes.data ?? []) as unknown as { semester_no: number; credits_earned: number; credits_registered: number }[]).map((r) => [r.semester_no, { no: r.semester_no, earned: Number(r.credits_earned), registered: Number(r.credits_registered) }])).values()].sort((a, b) => a.no - b.no);
    const today = istToday();
    const due = (set ?? []).filter((w) => !w.submittedAt && w.due >= today).sort((a, b) => a.due.localeCompare(b.due));
    return <StudentCourses choices={specialisation || language ? <CourseChoices key={`${specialisation?.id}${language?.language}`} studentId={sid} specialisation={specialisation} language={language} /> : null} title="Courses" parent={false} semesterId={s.id} semesterNo={st.semester_no} studentId={sid} family={[]} today={today} reg={semReg} courses={courses} mode={mode} prefs={prefs} allotted={!!s.electives_allotted_at} rejected={rejected}
      changes={changes} waits={waits} outside={outside} external={external} summary={creditSummary} past={past}
      attendance={((attData ?? []) as unknown as { subject: string; held: number; attended: number; percent: number; short: boolean; condoned: boolean }[]).filter((a) => a.held > 0).map((a) => ({ name: a.subject, pct: Number(a.percent), attended: a.attended, held: a.held, short: a.short && !a.condoned }))}
      work={set && { due: due.length, next: due[0]?.title ?? null, day: due[0]?.due ?? null }} />;
  }

  const runs = isExamsDept(session);
  const office = session?.staffRole === "office";
  const cbcs = runs || office || !!session?.isAdminScope;
  const summer = s.kind === "summer";
  // old links (?tab=semester, electives, rules, changes) land on the tab that now holds them
  const want = one(sp.tab);
  const map: Record<string, Tab> = { approvals: "approvals", semester: "approvals", electives: "approvals", reports: "reports",
    waitlists: cbcs ? "waitlists" : "approvals", credits: cbcs ? "credits" : "approvals", setup: cbcs ? "setup" : "approvals", rules: cbcs ? "setup" : "approvals", changes: cbcs ? "setup" : "reports" };
  let tab: Tab | undefined = want ? map[want] : undefined;
  const sectionsRead = () => supabase.rpc("semester_registration_sections" as never, { p_semester: s.id } as never).then(({ data }) => (data ?? []) as unknown as SectionCount[]);
  // the sections are read only where they are shown (Approvals), or to choose where a controller lands
  const sectionCounts = !tab || tab === "approvals" || (tab === "setup" && runs && !summer) ? await sectionsRead() : [];
  if (!tab) tab = runs && !summer && sectionCounts.length === 0 ? "setup" : "approvals";

  const frame = (children: React.ReactNode) => (
    <div>
      <PageHead title="Course registration"><PanelButton kind="secondary" label="How registration works"><div className="space-y-6">
        <Facts facts={[["Semester", kindWord], ["From", day(s.starts_on)], ["To", day(s.ends_on)]]} />
        <dl className="space-y-4">{STAFF_RULES.map(([k, v]) => <div key={k}><dt className="font-semibold">{k}</dt><dd>{v}</dd></div>)}</dl>
      </div></PanelButton></PageHead>
      <Tabs label="Course registration" items={([["approvals", "Approvals"], ...(cbcs ? [["waitlists", "Waiting lists"], ["credits", "Outside credits"]] as const : []), ["reports", "Reports"], ...(cbcs ? [["setup", "Set-up"]] as const : [])] as const)
        .map(([k, label]) => ({ href: `?tab=${k}`, label, active: tab === k }))} />
      {children}
    </div>);

  if (tab === "waitlists") {
    const [{ data: board }, { count: prov }] = await Promise.all([
      supabase.rpc("waitlist_board" as never, { p_semester: s.id } as never),
      supabase.schema("acad" as never).from("course_registration" as never).select("id", { count: "exact", head: true }).eq("semester_id", s.id).eq("pay_state", "provisional").in("status", ["registered", "approved"]),
    ]);
    return frame(<WaitlistDesk semesterId={s.id} rows={(board ?? []) as unknown as BoardWait[]} provisional={prov ?? 0} />);
  }
  if (tab === "credits") {
    const [{ data }, { data: ob }] = await Promise.all([
      supabase.rpc("external_credit_desk" as never, { p_status: "pending" } as never),
      supabase.rpc("outside_registration_board" as never, { p_semester: s.id } as never),   // 0870
    ]);
    return frame(<ExternalCreditDesk rows={(data ?? []) as unknown as DeskExternal[]} registered={(ob ?? []) as unknown as OutsideBoardRow[]} />);
  }
  if (tab === "reports") {
    const [{ data: rep }, { data: cc }] = await Promise.all([
      supabase.rpc("registration_report" as never, { p_semester: s.id } as never),
      supabase.rpc("course_registration_counts" as never, { p_semester: s.id } as never),
    ]);
    const scoped = session?.staffRole !== "office" && session?.staffRole !== "principal" && isScopedLead(session);
    return frame(<RegistrationReports rows={(rep ?? []) as unknown as ReportRow[]} courses={(cc ?? []) as unknown as CourseCount[]} semesterId={s.id} scoped={scoped} />);
  }
  if (tab === "setup") {
    const [{ data: st }, { data: win }, { data: hist }, { data: pcs }, { data: open }, { data: crs }, { data: progs }, { data: pq }, { data: rules }, { data: outSetup }] = await Promise.all([
      supabase.rpc("cbcs_settings" as never),
      supabase.from("semester" as never).select("add_drop_opens, add_drop_until, registration_opens, registration_closes, late_until, late_fine").eq("id", s.id).maybeSingle(),
      supabase.rpc("semester_window_history" as never, { p_semester: s.id } as never),
      supabase.schema("acad" as never).from("programme_course" as never).select("id, semester_no, course_fee, programme_id, course:course_id(code, name, credits)").not("elective_group", "is", null).limit(2000),
      supabase.rpc("open_elective_list" as never, { p_semester: s.id } as never),
      supabase.schema("acad" as never).from("course" as never).select("id, code, name").order("code").limit(3000),
      supabase.from("programme" as never).select("id, code, name").order("code").limit(500),
      supabase.schema("acad" as never).from("course_prerequisite" as never).select("course_id, needs_course_id, kind, min_point, course:course_id(code), needs:needs_course_id(code)").limit(3000),
      supabase.rpc("course_change_rules" as never),
      supabase.rpc("outside_course_setup" as never),   // 0870
    ]);
    const w = (win ?? {}) as unknown as { add_drop_opens: string | null; add_drop_until: string | null; registration_opens: string | null; registration_closes: string | null; late_until: string | null; late_fine: number | null };
    // programme codes come from the programme list read above (programme stays in public, programme_course is in acad)
    const progCode = new Map(((progs ?? []) as unknown as { id: number; code: string }[]).map((p) => [p.id, p.code]));
    const cb = st as unknown as CbcsSettings | null;
    return frame(<RegistrationSetup d={{
      semesterId: s.id, core: office, outside: (outSetup ?? null) as unknown as OutsideSetup | null, change: (rules ?? null) as unknown as ChangeRules | null,
      dates: runs && !summer ? { opened: sectionCounts.length > 0, registration_opens: w.registration_opens ?? null, registration_closes: w.registration_closes ?? null, late_until: w.late_until ?? null, late_fine: w.late_fine ?? null } : null,
      electives: runs && !summer ? { mode: s.elective_mode ?? "choose", allottedAt: s.electives_allotted_at } : null,
      cbcs: cb ? { settings: cb, opens: w.add_drop_opens ?? null, closes: w.add_drop_until ?? null, regCloses: w.registration_closes ?? null, history: (hist ?? []) as unknown as WindowChange[], open: (open ?? []) as unknown as OpenRow[],
        fees: ((pcs ?? []) as unknown as { id: number; semester_no: number; course_fee: number | null; programme_id: number; course: { code: string; name: string; credits: number } }[])
          .map((x) => ({ id: x.id, label: `${x.course.code} ${x.course.name}, ${progCode.get(x.programme_id)} semester ${x.semester_no}`, fee: x.course_fee, credits: Number(x.course.credits) })),
        courses: ((crs ?? []) as unknown as { id: number; code: string; name: string }[]).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` })),
        programmes: ((progs ?? []) as unknown as { id: number; code: string; name: string }[]).map((p) => ({ id: p.id, label: p.code })),
        prereqs: ((pq ?? []) as unknown as { course_id: number; needs_course_id: number; kind: string; min_point: number | null; course: { code: string }; needs: { code: string } }[])
          .map((p) => ({ course_id: p.course_id, needs_course_id: p.needs_course_id, kind: p.kind, min_point: p.min_point, course: p.course.code, needs: p.needs.code })) } : null,
    }} />);
  }
  // Approvals: the semester board (slips) and the course choices waiting
  const { data: regs } = await supabase.schema("acad" as never).from("course_registration" as never).select("id, status, programme_course_id, student_id, pc:programme_course_id(course:course_id(code, name))").eq("semester_id", s.id).eq("status", "registered").limit(500);
  await attach(supabase, regs ?? [], "student_id", "student", "student", "full_name, admission_no, photo_path, gender");
  const regRows = (regs ?? []) as unknown as { id: number; student: { full_name: string; admission_no: string; photo_path: string | null; gender: string | null } | null; pc: { course: { code: string; name: string } | null } | null }[];
  const pending: PendingRow[] = regRows.map((r) => ({ id: r.id, student: r.student?.full_name ?? "", photo: r.student?.photo_path ?? null, gender: r.student?.gender ?? null, adm: r.student?.admission_no ?? "", course: r.pc?.course ? `${r.pc.course.code} ${r.pc.course.name}` : "" }));
  const unallotted = runs && !summer && sectionCounts.length > 0 && s.elective_mode === "preference" && !s.electives_allotted_at;
  return frame(<>
      {unallotted && <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[8px] bg-panel p-4"><p className="mr-auto">Students have ranked their electives. The seats are not allotted yet.</p><Btn size={28} href="?tab=setup">Allot seats</Btn></div>}
      {sectionCounts.length > 0 ? <RegistrationDesk semesterId={s.id} sections={sectionCounts} runs={runs} override={office || !!session?.isAdminScope} />
        : summer ? pending.length > 0 && <p>In the summer semester courses are approved one by one, below.</p>
        : runs && <Empty icon="calendar" title="Registration is not open" action={<Btn kind="primary" href="?tab=setup">Open registration</Btn>} />}
      {pending.length > 0 && <ChoiceApprovals semesterId={s.id} pending={pending} canApprove={office || isScopedLead(session)} more={pending.length >= 500} />}
      {pending.length === 0 && sectionCounts.length === 0 && (!runs || summer) && <Empty art="marks-being-checked" icon="exams" title="Nothing to approve" line="Registration has not opened, or none of your sections is on it." />}
    </>);
}
