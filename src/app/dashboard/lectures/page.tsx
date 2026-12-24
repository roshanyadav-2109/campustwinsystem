import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { acad, attach } from "@/lib/acad-db";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { MyAttendance, type AttRow } from "@/components/courses/lectures";
import { PartsTable, MyCorrections, type PartRow, type Absence, type Correction } from "@/components/courses/attendance-parts";
import { isExamsDept } from "@/lib/roles";
import { CourseSessions, type CourseSessionsData } from "@/components/attendance/course-sessions";
import { Btn, Empty, Filter, FilterBar, PageHead, Tabs } from "@/ui/parts";
import { CorrectionsPanel } from "@/components/teacher/corrections-panel";
import { CourseSetup } from "@/components/lead/course-setup";
import { LabBatches } from "@/components/teacher/lab-batches";
import { LectureRegister, ShortageTable } from "@/components/teacher/lecture-marker";
import { LessonsView } from "@/components/lessons/lessons-view";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// A college student's "Attendance and topics": one menu item, attendance first, topics a click away.
function StudentTabs({ tab }: { tab: "attendance" | "topics" }) {
  const cls = (on: boolean) => `rounded-sm border px-3 py-1.5 text-[13px] font-medium ${on ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700 hover:bg-panel"}`;
  return (<nav aria-label="Attendance and topics" className="flex gap-1.5">
    <Link href="/dashboard/lectures" aria-current={tab === "attendance" ? "page" : undefined} className={cls(tab === "attendance")}>Attendance</Link>
    <Link href="/dashboard/lectures?tab=topics" aria-current={tab === "topics" ? "page" : undefined} className={cls(tab === "topics")}>Topics and materials</Link>
  </nav>);
}

// the clock in India (the timetable's times are local)
function istNow() { return new Date(Date.now() + 5.5 * 3600 * 1000); }

// Lecture attendance and the 75% rule (colleges and universities).
export default async function LecturesPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/lectures");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (session?.role === "student" && one(sp.tab) === "topics")
    return (<div className="space-y-4"><PageHeader title="Attendance and topics" description="What was covered, and how much of the syllabus is done." />
      <StudentTabs tab="topics" /><LessonsView sp={sp} embedded /></div>);
  const supabase = await createClient();
  const { data: semData } = await supabase.from("semester" as never).select("id, kind, starts_on, ends_on").eq("is_current", true).maybeSingle();
  const sem = semData as unknown as { id: number; kind: string; starts_on: string; ends_on: string } | null;
  if (!session || !year || !sem) return (<div className="space-y-4"><PageHeader title={session?.role === "student" ? "Attendance and topics" : "Lectures"} />{session?.role === "student" && <StudentTabs tab="attendance" />}<EmptyState art="nothing-yet" title="No current semester" hint="Ask the office to set the current semester." /></div>);
  const { data: sch } = await supabase.from("school").select("attendance_minimum, attendance_lock_mode, attendance_edit_days" as "id").eq("id", session.schoolId).maybeSingle();
  const rules = sch as unknown as { attendance_minimum: number; attendance_lock_mode: string; attendance_edit_days: number } | null;
  const minimum = Number(rules?.attendance_minimum ?? 75);
  const { data: cutData } = await supabase.from("semester" as never).select("attendance_cutoff").eq("id", sem.id).maybeSingle();
  const cutoff = (cutData as unknown as { attendance_cutoff: string | null } | null)?.attendance_cutoff ?? null;
  const mode = rules?.attendance_lock_mode ?? "daily";
  const lockNote = [
    mode === "daily" || mode === "both" ? `A lecture can be marked or corrected up to ${rules?.attendance_edit_days ?? 3} days later.` : "",
    (mode === "cutoff" || mode === "both") && cutoff ? `Attendance up to ${new Date(cutoff + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })} is frozen for exams after that date.` : "",
  ].filter(Boolean).join(" ") || null;
  const { data: waitData } = await supabase.schema("acad" as never).from("relaxation_request" as never).select("student_id, subject_id").eq("kind", "attendance").eq("status", "pending").eq("semester_id", sem.id);
  const waiting = ((waitData ?? []) as unknown as { student_id: number; subject_id: number }[]).map((w) => `${w.student_id}-${w.subject_id}`);

  if (session.role === "student" && session.studentId) {
    const since = new Date(istNow().getTime() - 15 * 86400000).toISOString().slice(0, 10);
    const [{ data }, { data: partsData }, { data: absData }, { data: corrData }, { data: sessData }] = await Promise.all([
      supabase.rpc("course_attendance" as never, { p_section: null, p_student: session.studentId } as never),
      supabase.rpc("course_attendance_parts" as never, { p_section: null, p_student: session.studentId } as never),
      acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", session.studentId).eq("status", "absent").not("period", "is", null).not("subject_id", "is", null).gte("on_date", since).order("on_date", { ascending: false }).limit(60),
      acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note").eq("student_id", session.studentId).order("created_at", { ascending: false }).limit(30),
      // every lecture with its topic, and the class average per course (0995)
      supabase.rpc("my_course_sessions" as never, { p_student: session.studentId } as never),
    ]);
    await Promise.all([attach(supabase, absData ?? [], "subject_id", "subject", "subject", "name"), attach(supabase, corrData ?? [], "subject_id", "subject", "subject", "name")]);
    const rows = (data ?? []) as unknown as AttRow[];
    const names = Object.fromEntries(rows.map((r) => [r.subject_id, r.subject]));
    const abs = ((absData ?? []) as unknown as (Omit<Absence, "subject"> & { subject: { name: string } | null })[]).map((a) => ({ ...a, subject: a.subject?.name ?? null }));
    const sent = ((corrData ?? []) as unknown as (Omit<Correction, "subject"> & { subject: { name: string } | null })[]).map((c) => ({ ...c, subject: c.subject?.name ?? null }));
    return (<div className="space-y-4"><PageHeader title="Attendance and topics" description={`Attendance this semester, per course. At least ${minimum}% is needed to sit the exam unless a course says otherwise.`} />
      <StudentTabs tab="attendance" />
      <MyAttendance rows={rows} minimum={minimum} waiting={waiting} />
      <CourseSessions data={sessData as unknown as CourseSessionsData | null} minimum={minimum} />
      <PartsTable rows={(partsData ?? []) as unknown as PartRow[]} names={names} minimum={minimum} />
      <MyCorrections studentId={session.studentId} absences={abs} sent={sent} /></div>);
  }

  const scope = await getStaffScope();
  const metas = scope.isAdmin ? scope.sectionMeta.length ? scope.sectionMeta : [] : scope.sectionMeta;
  const sections = (scope.isAdmin ? scope.sections.map((s) => ({ id: s.id, label: `${s.class_name}-${s.name}`, subjects: scope.subjectsByClass[s.class_id] ?? [] }))
    : metas.map((m) => ({ id: m.id, label: m.label, subjects: m.subjects })));
  // Heads of Department, Deans and coordinators also see their department's sections (shortage list; marking stays with teachers)
  if (!scope.isAdmin) {
    const { data: scoped } = await supabase.rpc("my_scope_sections" as never);
    for (const x of (scoped ?? []) as unknown as { id: number; label: string }[]) if (!sections.some((o) => o.id === x.id)) sections.push({ id: x.id, label: x.label, subjects: [] });
  }
  if (!sections.length) return (<div><PageHead title="Lectures"><Btn href="/dashboard/lectures/backlog">Backlog classes</Btn></PageHead><Empty icon="classes" title="No sections to show" line="They show once the office gives you courses." /></div>);
  // electives this teacher takes across sections: one roster for the whole course
  const { data: elData } = await supabase.rpc("my_elective_courses" as never);
  const electives = (elData ?? []) as unknown as { subject_id: number; subject_name: string; sections: number }[];
  const electiveId = Number(one(sp.elective)) || 0;
  const elective = electives.find((e) => e.subject_id === electiveId) ?? null;
  const sectionId = Number(one(sp.section)) || sections[0].id;
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  const { data: elR } = elective ? await supabase.rpc("course_roster" as never, { p_subject: elective.subject_id } as never) : { data: [] };
  const elRoster = (elR ?? []) as unknown as { student_id: number; student_name: string; roll_no: number | null; section_id: number; section_label: string }[];
  const subjectIds = [...new Set([...section.subjects.map((x) => x.id), ...(elective ? [elective.subject_id] : [])])];
  // today's timetable for this section, to preselect the lecture on now (or the last one that ended)
  const nowIST = istNow();
  const isoDow = nowIST.getUTCDay() === 0 ? 7 : nowIST.getUTCDay();
  const [roster, att, { data: partData }, { data: batchData }, { data: mineData }, { data: corrData }, { data: todaySlots }, { data: bellData }] = await Promise.all([
    getSectionStudents(section.id, year.id),
    supabase.rpc("course_attendance" as never, { p_section: section.id, p_student: null } as never),
    subjectIds.length ? supabase.from("subject").select("id, name, components, attendance_minimum, part_minimum, parts_count, minimum_by_exams" as "id").in("id", subjectIds) : Promise.resolve({ data: [] }),
    supabase.from("section_batch_member" as never).select("label, student_id").eq("section_id", section.id),
    supabase.from("teacher_allotment").select("id, staff_id, subject_id, component, batch, is_class_teacher, staff:staff_id(full_name)" as "id").eq("section_id", section.id).eq("academic_year_id", year.id),
    acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note").eq("status", "pending").order("created_at").limit(100),
    elective ? Promise.resolve({ data: [] }) : acad(supabase).from("timetable_slot" as never).select("period_no, subject_id, staff_id").eq("section_id", section.id).eq("academic_year_id", year.id).eq("day_of_week", isoDow),
    elective ? Promise.resolve({ data: [] }) : acad(supabase).from("timetable_period" as never).select("period_no, start_time, end_time, is_break"),
  ]);
  const suggest = (() => {
    const hhmm = nowIST.toISOString().slice(11, 16);
    const times = new Map(((bellData ?? []) as unknown as { period_no: number; start_time: string; end_time: string; is_break: boolean }[]).filter((p) => !p.is_break).map((p) => [p.period_no, p]));
    const mine = ((todaySlots ?? []) as unknown as { period_no: number; subject_id: number | null; staff_id: number | null }[])
      .filter((x) => x.subject_id && section.subjects.some((c) => c.id === x.subject_id) && (scope.isAdmin || x.staff_id === session.staffId) && times.has(x.period_no))
      .sort((a, b) => a.period_no - b.period_no);
    const on = mine.find((x) => times.get(x.period_no)!.start_time.slice(0, 5) <= hhmm && hhmm <= times.get(x.period_no)!.end_time.slice(0, 5));
    const last = [...mine].reverse().find((x) => times.get(x.period_no)!.end_time.slice(0, 5) < hhmm);
    const pick = on ?? last ?? null;
    return pick ? { subjectId: pick.subject_id!, period: pick.period_no, now: !!on } : null;
  })();
  await Promise.all([attach(supabase, corrData ?? [], "subject_id", "subject", "subject", "name"), attach(supabase, corrData ?? [], "student_id", "student", "student", "full_name")]);
  const subjRows = (partData ?? []) as unknown as { id: number; name: string; components: string[]; attendance_minimum: number | null; part_minimum: Record<string, number>; parts_count: string; minimum_by_exams: boolean }[];
  const partsOf = new Map(subjRows.map((x) => [x.id, x.components]));
  const batchMap = new Map<string, number[]>();
  for (const b of (batchData ?? []) as unknown as { label: string; student_id: number }[]) batchMap.set(b.label, [...(batchMap.get(b.label) ?? []), b.student_id]);
  const batches = [...batchMap.entries()].sort().map(([label, ids]) => ({ label, ids }));
  const allot = (mineData ?? []) as unknown as { id: number; staff_id: number; subject_id: number; component: string | null; batch: string | null; is_class_teacher: boolean; staff: { full_name: string } | null }[];
  const isCt = allot.some((a) => a.staff_id === session.staffId && a.is_class_teacher);
  const allowed = scope.isAdmin ? undefined : allot.filter((a) => a.staff_id === session.staffId).map((a) => ({ subject_id: a.subject_id, component: a.component, batch: a.batch }));
  const inbox = ((corrData ?? []) as unknown as (Omit<Correction, "subject" | "student"> & { subject: { name: string } | null; student: { full_name: string } | null })[]).map((c) => ({ ...c, subject: c.subject?.name ?? null, student: c.student?.full_name ?? "" }));
  const view = one(sp.view);
  {
    // everyone: the register, who is short, and the set-up a tab away. Teachers open on the register; the head and the office on who is short.
    const admin = scope.isAdmin;
    const base = elective ? `?elective=${elective.subject_id}` : `?section=${section.id}`;
    const marks = !!elective || section.subjects.length > 0;
    const tab = !elective && view === "setup" && (isCt || admin) ? "setup" : !elective && view === "courses" && admin ? "courses" : view === "short" || !marks || (admin && !elective && view !== "mark" && !one(sp.subject)) ? "short" : "mark";
    const short = (att.data ?? []) as unknown as AttRow[];
    const keep = tab === "mark" && !admin ? "" : `&view=${tab}`;
    const { data: staffData } = tab === "courses" ? await supabase.from("staff").select("id, full_name").in("role", ["subject_teacher", "class_teacher", "principal"]).order("full_name").limit(1000) : { data: [] };
    const classFilter = <Filter label="Class" items={[...sections.map((x) => ({ href: `?section=${x.id}${keep}`, label: x.label, active: !elective && x.id === section.id })),
      ...(tab === "setup" || tab === "courses" ? [] : electives.map((e) => ({ href: `?elective=${e.subject_id}`, label: `${e.subject_name} (elective, ${e.sections} sections)`, active: e.subject_id === electiveId })))]} />;
    // the home page's Take attendance names the course and the period
    const asked = Number(one(sp.subject)) && Number(one(sp.period)) ? { subjectId: Number(one(sp.subject)), period: Number(one(sp.period)) } : null;
    return (
      <div>
        <PageHead title="Lectures">
          <CorrectionsPanel rows={inbox} course="Course" />
          <Btn href="/dashboard/lectures/backlog">Backlog classes</Btn>
          {(isCt || admin) && <Btn href={`/dashboard/attendance?section=${section.id}`}>Day attendance</Btn>}
        </PageHead>
        <Tabs label="Lectures" items={[
          ...(admin ? [] : marks ? [{ href: base, label: "Take attendance", active: tab === "mark" }] : []),
          ...(elective ? [] : [{ href: `${base}&view=short`, label: "Short of attendance", active: tab === "short", needs: short.filter((r) => r.short && !r.condoned).length }]),
          ...(admin && marks ? [{ href: `${base}&view=mark`, label: "Take attendance", active: tab === "mark" }] : []),
          ...(admin && !elective ? [{ href: `${base}&view=courses`, label: "Courses", active: tab === "courses" }] : []),
          ...((isCt || admin) && !elective ? [{ href: `${base}&view=setup`, label: "Lab batches", active: tab === "setup" }] : []),
        ]} />
        {tab !== "mark" && <FilterBar label="Lectures filters">{classFilter}</FilterBar>}
        {tab === "courses" ? <CourseSetup key={section.id} sectionId={section.id} minimum={minimum} canRule={isExamsDept(session)} batches={batches.map((b) => b.label)}
            courses={subjRows.map((x) => ({ id: x.id, name: x.name, parts: x.components ?? ["theory"], count: x.parts_count, minimum: x.attendance_minimum, partMin: x.part_minimum ?? {}, byExams: x.minimum_by_exams })).sort((a, b) => a.name.localeCompare(b.name))}
            teachers={allot.filter((a) => a.component && !a.is_class_teacher).map((a) => ({ id: a.id, staff: a.staff?.full_name ?? "", subject_id: a.subject_id, component: a.component!, batch: a.batch }))}
            staff={((staffData ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }))} />
          : tab === "setup" ? <LabBatches key={section.id} sectionId={section.id} roster={roster.map((r) => ({ id: r.id, name: r.name, roll: r.roll }))} batches={batches} />
          : tab === "short" ? <ShortageTable rows={short} minimum={minimum} waiting={waiting} />
          : elective ? <LectureRegister key={`el-${elective.subject_id}`} classFilter={classFilter} soFar={[]} sectionId={elRoster[0]?.section_id ?? section.id} electiveSubject={elective.subject_id} lockNote={lockNote}
              subjects={[{ id: elective.subject_id, name: elective.subject_name, parts: partsOf.get(elective.subject_id) }]} roster={elRoster.map((r) => ({ id: r.student_id, name: r.student_name, roll: r.roll_no, section: r.section_label }))} />
          : <LectureRegister key={`${section.id}-${asked?.subjectId ?? 0}-${asked?.period ?? 0}`} classFilter={classFilter} soFar={short} sectionId={section.id} lockNote={lockNote} batches={batches} allowed={allowed} suggest={asked ?? suggest}
              subjects={section.subjects.map((x) => ({ id: x.id, name: x.name, parts: partsOf.get(x.id) }))} roster={roster.map((r) => ({ id: r.id, name: r.name, roll: r.roll }))} />}
      </div>
    );
  }
}
