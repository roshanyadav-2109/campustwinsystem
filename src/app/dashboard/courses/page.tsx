import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isScopedLead, isExamsDept } from "@/lib/roles";
import Link from "@/components/ui/hover-link";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { CourseOffice, MyCourses, type ElectiveRow, type PendingRow, type MyCourse } from "@/components/courses/courses";
import { MySemesterRegistration, RegistrationDesk, type MyReg, type SectionCount } from "@/components/courses/semester-registration";
import { getMyChildren } from "@/lib/data/analytics";
import { RegistrationSlip } from "@/components/courses/registration-slip";
import { RegistrationReports, type ReportRow, type CourseCount } from "@/components/courses/registration-reports";
import { RepeatAndWithdraw, CourseChangeDesk, type CourseChanges, type ChangeRules } from "@/components/courses/repeat-withdraw";
import type { ChangeRow } from "@/app/dashboard/courses/repeat-actions";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Course registration for the current semester (colleges and universities).
export default async function CoursesPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/courses");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  const supabase = await createClient();
  const { data: sem } = await supabase.from("semester" as never).select("id, kind, starts_on, ends_on, elective_mode, electives_allotted_at").eq("is_current", true).maybeSingle();
  const s = sem as unknown as { id: number; kind: string; starts_on: string; ends_on: string; elective_mode: "choose" | "preference"; electives_allotted_at: string | null } | null;
  if (!s) return (<div><PageHeader title="Courses" /><EmptyState art="nothing-yet" title="No current semester" hint="The office sets the semester in Settings, Programmes and courses." /></div>);

  // parents: each child's semester registration (they may register for them)
  if (session?.role === "guardian") {
    const kids = await getMyChildren();
    const regs = await Promise.all(kids.map(async (k) => ({ k, r: (await supabase.rpc("my_semester_registration" as never, { p_student: k.id, p_semester: s.id } as never)).data as unknown as MyReg | null,
      ch: (await supabase.rpc("course_changes" as never, { p_student: k.id, p_semester: s.id } as never)).data as unknown as CourseChanges | null })));
    const shown = regs.filter((x) => x.r);
    return (<div className="space-y-4"><PageHeader title="Semester registration" description="Your children's registration for this semester. You can register for them; electives are chosen by the student." />
      {shown.length === 0 ? <EmptyState art="nothing-yet" title="No semester registration open" hint="Registration opens when the office starts it for your semester. You get a notification when it does." /> : shown.map(({ k, r }) => <MySemesterRegistration key={k.id} semesterId={s.id} studentId={k.id} reg={r!} name={k.full_name} />)}
      {regs.map(({ k, ch }) => ch ? <RepeatAndWithdraw key={`ch-${k.id}`} semesterId={s.id} studentId={k.id} data={ch} /> : null)}</div>);
  }
  if (session?.role === "student" && session.studentId) {
    const { data: mine } = await supabase.rpc("student_semester" as never, { p_student: session.studentId, p_semester: s.id } as never);
    const st = ((mine ?? []) as unknown as { programme_id: number; semester_no: number }[])[0];
    if (!st) return (<div><PageHeader title="My courses" /><EmptyState art="nothing-yet" title="Your programme is not set up yet" hint="Ask the office to add you to your programme and semester." /></div>);
    const [pcs, regs, rej, prefData] = await Promise.all([
      supabase.from("programme_course" as never).select("id, elective_group, seat_limit, course:course_id(id, code, name, kind, credits, shared_seat_limit)").eq("programme_id", st.programme_id).eq("semester_no", st.semester_no),
      supabase.from("course_registration" as never).select("programme_course_id, status").eq("semester_id", s.id).eq("student_id", session.studentId).neq("status", "dropped"),
      supabase.from("course_registration" as never).select("drop_reason, pc:programme_course_id(course:course_id(code, name))").eq("semester_id", s.id).eq("student_id", session.studentId).eq("status", "dropped").not("drop_reason", "is", null),
      supabase.from("elective_preference" as never).select("programme_course_id, elective_group, rank").eq("semester_id", s.id).eq("student_id", session.studentId).order("rank"),
    ]);
    const prefs: Record<string, number[]> = {};
    for (const x of (prefData.data ?? []) as unknown as { programme_course_id: number; elective_group: string }[]) (prefs[x.elective_group] ??= []).push(x.programme_course_id);
    const rejected = ((rej.data ?? []) as unknown as { drop_reason: string | null; pc: { course: { code: string; name: string } } }[]).map((r) => ({ course: `${r.pc.course.code} ${r.pc.course.name}`, reason: r.drop_reason }));
    const reg = new Map(((regs.data ?? []) as unknown as { programme_course_id: number; status: string }[]).map((r) => [r.programme_course_id, r.status]));
    const [{ data: used }, { data: regData }, { data: chData }] = await Promise.all([
      supabase.rpc("course_seat_usage" as never, { p_semester: s.id } as never),
      supabase.rpc("my_semester_registration" as never, { p_student: session.studentId, p_semester: s.id } as never),
      supabase.rpc("course_changes" as never, { p_student: session.studentId, p_semester: s.id } as never),
    ]);
    const changes = (chData ?? null) as unknown as CourseChanges | null;
    const semReg = (regData ?? null) as unknown as MyReg | null;
    // seats left: the course's shared limit across programmes when it has one, else this programme's own
    const usage = new Map(((used ?? []) as unknown as { programme_course_id: number; used: number; shared_used: number | null; shared_limit: number | null }[]).map((u) => [u.programme_course_id, u]));
    const pcRows = (pcs.data ?? []) as unknown as { id: number; elective_group: string | null; seat_limit: number | null; course: { id: number; code: string; name: string; kind: string; credits: number; shared_seat_limit: number | null } }[];
    const { data: pq } = await supabase.from("course_prerequisite" as never).select("course_id, kind, needs:needs_course_id(code)").in("course_id", pcRows.length ? pcRows.map((x) => x.course.id) : [0]);
    const needs = new Map<number, string[]>();
    for (const q of (pq ?? []) as unknown as { course_id: number; kind: string; needs: { code: string } | null }[]) (needs.get(q.course_id) ?? needs.set(q.course_id, []).get(q.course_id)!).push(`${q.needs?.code ?? ""} ${q.kind}`);
    const courses: MyCourse[] = pcRows.map((x) => {
      const u = usage.get(x.id);
      const left = [x.seat_limit != null ? x.seat_limit - Number(u?.used ?? 0) : null, x.course.shared_seat_limit != null ? x.course.shared_seat_limit - Number(u?.shared_used ?? 0) : null]
        .filter((v): v is number => v != null);
      const usedHere = Number(u?.used ?? 0);
      const { id: cid, code, name, kind, credits } = x.course;
      return { id: x.id, group: x.elective_group, seats: left.length ? usedHere + Math.max(Math.min(...left), 0) : null, used: usedHere, status: reg.get(x.id) ?? null, needs: needs.get(cid)?.join(", ") ?? null, code, name, kind, credits };
    });
    if (one(sp.slip) && semReg && (semReg.status === "registered" || semReg.status === "approved")) {
      return <RegistrationSlip school={session.school.name} student={{ name: session.fullName, id: session.studentId }} semester={{ kind: s.kind, starts_on: s.starts_on, ends_on: s.ends_on, no: st.semester_no }}
        reg={semReg} courses={courses.filter((c) => c.status)} />;
    }
    const needsReg = semReg && (semReg.status === "open" || semReg.status === "held");
    return (
      <div className="space-y-4">
        <PageHeader title="My courses" description={`Semester ${st.semester_no} (${s.kind} semester). ${needsReg ? "Register for the semester first, then choose one course in each choice group." : "Choose one course in each choice group."}`} />
        {semReg && <MySemesterRegistration semesterId={s.id} studentId={session.studentId} reg={semReg} />}
        {rejected.length > 0 && <div className="rounded-sm border border-down bg-white px-3 py-2 text-[13px] text-down">{rejected.map((r, i) => <p key={i}>{r.course}: not approved{r.reason ? ` (${r.reason})` : ""}. You can choose again.</p>)}</div>}
        {!needsReg && <MyCourses semesterId={s.id} studentId={session.studentId} courses={courses} locked={semReg?.status === "approved"} mode={s.elective_mode ?? "choose"} prefs={prefs} allotted={!!s.electives_allotted_at} />}
        {!needsReg && changes && <RepeatAndWithdraw semesterId={s.id} studentId={session.studentId} data={changes} />}
      </div>
    );
  }

  const runs = isExamsDept(session);
  const { data: secData } = await supabase.rpc("semester_registration_sections" as never, { p_semester: s.id } as never);
  const sectionCounts = (secData ?? []) as unknown as SectionCount[];
  const tab = one(sp.tab) === "electives" ? "electives" : one(sp.tab) === "reports" ? "reports" : one(sp.tab) === "changes" ? "changes" : one(sp.tab) === "semester" || runs || sectionCounts.length ? "semester" : "electives";
  const tabs = (
    <div className="flex flex-wrap gap-1.5">{([["semester", "Semester registration"], ["electives", "Electives and approvals"], ["reports", "Reports"], ["changes", "Withdrawals and repeats"]] as const).map(([k, l]) => (
      <Link key={k} href={`?tab=${k}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${tab === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</Link>))}</div>);
  if (tab === "changes") {
    const [{ data: rules }, { data: list }] = await Promise.all([
      supabase.rpc("course_change_rules" as never),
      supabase.rpc("course_changes_list" as never, { p_semester: s.id } as never),
    ]);
    const canSet = runs || session?.staffRole === "office" || !!session?.isAdminScope;
    const rows = (list ?? []) as unknown as ChangeRow[];
    return (
      <div className="space-y-4">
        <PageHeader title="Course registration" description="Students withdrawing from a course (W on the grade card) and taking failed courses again with a junior section. Both stay off until set here." />
        {tabs}
        {rules && (canSet || rows.length) ? <CourseChangeDesk rules={rules as unknown as ChangeRules} rows={rows} canSet={canSet} />
          : <EmptyState art="nothing-yet" title="No withdrawals or repeats this semester" />}
      </div>
    );
  }
  if (tab === "reports") {
    const [{ data: rep }, { data: cc }] = await Promise.all([
      supabase.rpc("registration_report" as never, { p_semester: s.id } as never),
      supabase.rpc("course_registration_counts" as never, { p_semester: s.id } as never),
    ]);
    return (
      <div className="space-y-4">
        <PageHeader title="Course registration" description="Registration by department, programme and section, and seats per course. Heads of department and Deans see their own sections." />
        {tabs}
        <RegistrationReports rows={(rep ?? []) as unknown as ReportRow[]} courses={(cc ?? []) as unknown as CourseCount[]} />
      </div>
    );
  }
  if (tab === "semester") {
    const { data: dates } = await supabase.from("semester" as never).select("registration_opens, registration_closes, late_until, late_fine").eq("id", s.id).maybeSingle();
    return (
      <div className="space-y-4">
        <PageHeader title="Course registration" description={`${s.kind === "odd" ? "Odd" : s.kind === "even" ? "Even" : "Summer"} semester, ${s.starts_on.split("-").reverse().join("/")} to ${s.ends_on.split("-").reverse().join("/")}.`} />
        {tabs}
        <RegistrationDesk semesterId={s.id} sections={sectionCounts} runs={runs} summer={s.kind === "summer"} override={!!session && (session.staffRole === "office" || session.isAdminScope)}
          electiveMode={s.elective_mode ?? "choose"} allottedAt={s.electives_allotted_at} semester={(dates ?? { registration_opens: null, registration_closes: null, late_until: null, late_fine: null }) as never} />
      </div>
    );
  }
  const [pcs, regs] = await Promise.all([
    (async () => {
      let q = supabase.from("programme_course" as never).select("id, semester_no, elective_group, seat_limit, programme:programme_id(code), course:course_id(code, name, credits)").not("elective_group", "is", null);
      if (session?.staffRole !== "office" && session?.staffRole !== "principal" && isScopedLead(session)) {
        const { data: mine } = await supabase.rpc("my_scope_programmes" as never);
        q = q.in("programme_id", ((mine ?? []) as unknown as { id: number }[]).map((x) => Number(x.id)));
      }
      return q.limit(2000);
    })(),
    supabase.from("course_registration" as never).select("id, status, programme_course_id, student:student_id(full_name, admission_no), pc:programme_course_id(course:course_id(code, name))").eq("semester_id", s.id).eq("status", "registered").limit(500),
  ]);
  const { data: used } = await supabase.rpc("course_seat_usage" as never, { p_semester: s.id } as never);
  const usedBy = new Map(((used ?? []) as unknown as { programme_course_id: number; used: number }[]).map((u) => [u.programme_course_id, Number(u.used)]));
  const regRows = (regs.data ?? []) as unknown as { id: number; status: string; programme_course_id: number; student: { full_name: string; admission_no: string } | null; pc: { course: { code: string; name: string } | null } | null }[];
  const electives: ElectiveRow[] = ((pcs.data ?? []) as unknown as { id: number; semester_no: number; elective_group: string; seat_limit: number | null; programme: { code: string }; course: { code: string; name: string; credits: number } }[])
    .map((x) => ({ id: x.id, programme: x.programme.code, semester: x.semester_no, group: x.elective_group, seats: x.seat_limit, code: x.course.code, name: x.course.name, used: usedBy.get(x.id) ?? 0 }));
  const pending: PendingRow[] = regRows.filter((r) => r.status === "registered").map((r) => ({ id: r.id, student: r.student?.full_name ?? "", adm: r.student?.admission_no ?? "", course: r.pc?.course ? `${r.pc.course.code} ${r.pc.course.name}` : "" }));
  return (
    <div className="space-y-4">
      <PageHeader title="Course registration" description={`${s.kind === "odd" ? "Odd" : "Even"} semester, ${s.starts_on.split("-").reverse().join("/")} to ${s.ends_on.split("-").reverse().join("/")}. ${regRows.length >= 500 ? "500+" : regRows.length} waiting for approval.`} />
      {tabs}
      <CourseOffice semesterId={s.id} electives={electives} pending={pending} canEdit={session?.staffRole === "office"} canApprove={session?.staffRole === "office" || isScopedLead(session)} />
    </div>
  );
}
