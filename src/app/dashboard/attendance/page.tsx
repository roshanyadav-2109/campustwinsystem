import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { fmtDate, fmtMonth } from "@/i18n/format";
import { AttendanceBoard } from "@/components/attendance/attendance-board";
import { AttendanceOverview } from "@/components/attendance/attendance-overview";
import { getAttendanceDaily } from "@/lib/data/charts";
import { AttendanceAdminControls } from "@/components/attendance/attendance-admin-controls";
import { CorrectionsPanel } from "@/components/teacher/corrections-panel";
import { DetailedSectionAttendance } from "@/components/attendance/detailed-section-attendance";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { getDateAttendance, getApprovedLeaveIds, getHolidayFor, getSectionAttendanceSummary, getLatestAttendanceDate, getLatestAttendanceDateAll, getAttendanceOverview, getSectionAttendanceRange } from "@/lib/data/attendance";
import type { AttStatus } from "@/app/dashboard/attendance/actions";

import { numParam, strParam } from "@/lib/utils";
import { guardTab, roleCanOpen } from "@/lib/access";
import { onPhone } from "@/phone/on-phone";
import { StudentAttendance } from "@/components/student/attendance";
import { readOwnAttendance } from "@/components/student/attendance-data";
import { createClient } from "@/lib/supabase/server";
import { acad, attach } from "@/lib/acad-db";
import type { Correction } from "@/components/courses/attendance-parts";
import { Btn, Empty, PageHead } from "@/ui/parts";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const str = strParam;

// Page frame for a short message with one next step.
function Message({ title, heading, line, action }: { title: string; heading: string; line?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div>
      <PageHead title={title} />
      <Empty icon="attendance" title={heading} line={line} action={action} className="py-10" />
    </div>
  );
}

// the date n days ago in India
function daysAgoIST(n: number) { return new Date(Date.now() + 5.5 * 3600 * 1000 - n * 86400000).toISOString().slice(0, 10); }

export default async function AttendancePage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/attendance");
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;
  const { t, locale } = await getDashT();
  const year = await getCurrentYear();

  // ---- Owner: view own / child attendance ----
  if (session.role === "student" || session.role === "guardian") {
    let studentId = session.studentId;
    let children: { id: number; full_name: string; admission_no: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      { const asked = num(sp.child) ?? await chosenChildCookie(); studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null; }
    }
    if (!studentId || !year) return <div><PageHead title={t("attendance.title")} /><p>{t("common.noData")}. {higherWords("Ask the class teacher or the office.", session.school.edition)}</p></div>;
    const higherEd = !!session.school.higherEd, parent = session.role === "guardian";
    const data = await readOwnAttendance(studentId, { schoolId: session.schoolId, yearId: year.id, higherEd, wholeDays: true });
    // leave is asked for by a school's parents, and by college and university students themselves
    const mayApply = parent !== higherEd && roleCanOpen(session.navRole, "/dashboard/leave", session.school.modules, session.school.edition, session.accessTypes);
    return <StudentAttendance phone={await onPhone()} key={studentId} title={t("attendance.title")} data={data} parent={parent} higherEd={higherEd} family={children.map((c) => ({ id: c.id, name: c.full_name }))} leaveHref={mayApply ? "/dashboard/leave" : null} />;
  }

  // ---- Principal / Office: aggregate attendance (no per-pupil board) ----
  // Both see the day/month overview; the PRINCIPAL can also drill into a
  // section for per-student detail.
  if (session.seesAll) {
    const year = await getCurrentYear();
    if (!year) return <Message title={t("attendance.title")} heading={higherWords("No school year is open yet", session.school.edition)} line="Started on the Promotion page." />;

    const period: "day" | "month" = str(sp.period) === "month" ? "month" : "day";
    const date = str(sp.date) ?? (await getLatestAttendanceDateAll(year.id)) ?? new Date().toISOString().slice(0, 10);
    const month = str(sp.month) ?? date.slice(0, 7);

    let start = date, end = date, label = fmtDate(locale, date);
    if (period === "month") {
      const [y, m] = month.split("-").map(Number);
      start = `${month}-01`;
      end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      label = fmtMonth(locale, `${month}-01`);
    }

    // the principal and the head of the institution can open any class from the overview (read)
    const isPrincipal = session.staffRole === "principal" || session.staffRole === "management";
    const selectedSection = isPrincipal ? num(sp.section) : null;
    // the 30-day trend only for the overview (a section's own page does not draw it)
    const [overview, trend] = await Promise.all([getAttendanceOverview(start, end, year.id), selectedSection ? null : getAttendanceDaily(year.id, 30)]);

    const hrefForSection = isPrincipal
      ? (secId: number) => {
          const qs = new URLSearchParams({ period });
          if (period === "day") qs.set("date", date); else qs.set("month", month);
          qs.set("section", String(secId));
          return `/dashboard/attendance?${qs.toString()}`;
        }
      : undefined;

    // Selecting a section opens its own detail page (not shown below the overview).
    if (isPrincipal && selectedSection) {
      const detail = await getSectionAttendanceRange(selectedSection, start, end, year.id);
      let sectionLabel = "";
      for (const c of overview.classes) {
        const sec = c.sections.find((x) => x.id === selectedSection);
        if (sec) { sectionLabel = `${c.name}-${sec.name}`; break; }
      }
      const backQs = new URLSearchParams({ period });
      if (period === "day") backQs.set("date", date); else backQs.set("month", month);
      return (
        <div>
          <PageHead title={`${t("common.class")} ${sectionLabel}`} back={{ href: `/dashboard/attendance?${backQs.toString()}`, label: t("x.attendanceOverview") }} />
          <AttendanceAdminControls keepSection period={period} date={date} month={month} />
          <DetailedSectionAttendance students={detail} period={period} />
        </div>
      );
    }

    return (
      <div>
        <PageHead title={t("attendance.title")} />
        <AttendanceAdminControls period={period} date={date} month={month} />
        <AttendanceOverview overview={overview} label={label} period={period} hrefForSection={hrefForSection} trend={trend?.days} />
      </div>
    );
  }

  // ---- Teachers: mark (own class) or read-only (subject sections) ----
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return <Message title={t("attendance.title")} heading={t("x.attNoSections")} line="Ask the office for a class." />;
  }
  const yearId = num(sp.year) ?? scope.currentYearId;

  // Show ALL of the teacher's sections. Marking is a CLASS TEACHER duty, decided
  // PER selected section: they may mark only the section(s) they class-teach;
  // every other section (subject-only, or for principal/office) is read-only.
  const ctIds = new Set(scope.sectionMeta.filter((m) => m.isClassTeacher).map((m) => m.id));
  const sections = scope.sections;
  const section = sections.find((s) => s.id === num(sp.section)) ?? sections.find((s) => s.id === scope.classSectionId) ?? sections[0]; // their own class first
  const canMark = ctIds.has(section.id);
  // The class teacher marks today, so the register opens on today; a read-only view opens on the last marked day.
  const date = str(sp.date) ?? (canMark ? daysAgoIST(0) : (await getLatestAttendanceDate(section.id)) ?? daysAgoIST(0));

  const supabase = await createClient();
  // the institution's own minimum attendance (Settings > Attendance rules), not a fixed 75%
  const { data: minRow } = await supabase.from("school").select("attendance_minimum" as "id").eq("id", session.schoolId).maybeSingle();
  const minimum = Number((minRow as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75;
  // Twin insight inputs (owner, 4 Dec): the section's recent daily figures and each student's absent run before this date
  const since21 = new Date(`${date}T00:00:00Z`); since21.setUTCDate(since21.getUTCDate() - 21);
  const [roster, initialMap, summaryMap, onLeave, holidayName, { data: corrData }, { data: dailyData }, { data: recentData }] = await Promise.all([
    getSectionStudents(section.id, yearId),
    getDateAttendance(section.id, date),
    getSectionAttendanceSummary(section.id, yearId),
    getApprovedLeaveIds(section.id, date),
    getHolidayFor(section.id, date),
    // whole-day corrections asked by students or parents, for the class teacher (lecture ones are on Lectures)
    canMark
      ? acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note, by_parent").eq("section_id", section.id).eq("status", "pending").is("period", null).order("created_at").limit(100)
      : Promise.resolve({ data: [] }),
    supabase.rpc("section_attendance_daily" as never, { p_section: section.id, p_days: 60 } as never),
    acad(supabase).from("attendance_record").select("student_id, on_date, status" as "on_date").eq("section_id", section.id).is("period", null)
      .lt("on_date", date).gte("on_date", since21.toISOString().slice(0, 10)).order("on_date", { ascending: false }).limit(3000),
  ]);
  // absent run: consecutive marked days absent, counting back from the day before `date`
  const streak: Record<number, number> = {};
  {
    const recent = ((recentData ?? []) as unknown as { student_id: number; on_date: string; status: string }[]).filter((x) => x.status !== "holiday");
    const done = new Set<number>();
    for (const x of recent) { // newest first
      if (done.has(x.student_id)) continue;
      if (x.status === "absent") streak[x.student_id] = (streak[x.student_id] ?? 0) + 1;
      else done.add(x.student_id);
    }
  }
  const daily = ((dailyData ?? []) as unknown as { on_date: string; present: number; total: number }[])
    .map((d) => ({ on_date: d.on_date, present: Number(d.present), total: Number(d.total) }));
  await attach(supabase, corrData ?? [], "student_id", "student", "student", "full_name, photo_path, gender");
  const inbox = ((corrData ?? []) as unknown as (Omit<Correction, "student"> & { by_parent: boolean; student: { full_name: string; photo_path: string | null; gender: string | null } | null })[])
    .map((c) => ({ ...c, subject: null, student: c.student?.full_name ?? "", photo: c.student?.photo_path ?? null, gender: c.student?.gender ?? null }));
  const initial: Record<number, AttStatus> = {};
  for (const [k, v] of initialMap) if (v !== "holiday") initial[k] = v as AttStatus;
  const summary: Record<number, { pct: number; present: number; total: number }> = {};
  for (const [k, v] of summaryMap) summary[k] = { pct: v.pct, present: v.present, total: v.total };

  return (
    <AttendanceBoard key={`${section.id}-${date}`} years={scope.years} sections={sections} sectionId={section.id} yearId={yearId} date={date} roster={roster} initial={initial} summary={summary} onLeave={onLeave} holidayName={holidayName} minimum={minimum} insight={{ daily, streak }} readOnly={!canMark}
      tools={<>
        <CorrectionsPanel rows={inbox} />
        {/* at a college or university the lecture is the register; this day view is extra */}
        {session.school.higherEd && <Btn icon="chalkboard" href={`/dashboard/lectures?section=${section.id}`}>Mark lectures</Btn>}
      </>} />
  );
}
