import { chosenChildCookie } from "@/lib/chosen-child-server";
import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { fmtDate, fmtMonth } from "@/i18n/format";
import { AttendanceFilters } from "@/components/attendance/attendance-filters";
import { AttendanceBoard } from "@/components/attendance/attendance-board";
import { AttendanceOverview } from "@/components/attendance/attendance-overview";
import { getAttendanceDaily } from "@/lib/data/charts";
import { AttendanceAdminControls } from "@/components/attendance/attendance-admin-controls";
import { DetailedSectionAttendance } from "@/components/attendance/detailed-section-attendance";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { getDateAttendance, getApprovedLeaveIds, getHolidayFor, getSectionAttendanceSummary, getStudentAttendance, getLatestAttendanceDate, getLatestAttendanceDateAll, getAttendanceOverview, getSectionAttendanceRange } from "@/lib/data/attendance";
import type { AttStatus } from "@/app/dashboard/attendance/actions";

import { numParam, strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { acad, attach } from "@/lib/acad-db";
import type { Absence, Correction } from "@/components/courses/attendance-parts";
import { CourseSessions, type CourseSessionsData } from "@/components/attendance/course-sessions";
import { MyCorrections, CorrectionsInbox } from "@/components/attendance/corrections";
import { Card, Empty, PageHead, Track, fmtPct } from "@/ui/parts";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const str = strParam;
// a day's status as a word with a dot (present green, absent ink, the rest quiet)
const statusCls: Record<string, string> = { present: "ct-ok", absent: "text-[var(--ct-text)]", leave: "text-[var(--ct-muted)]", holiday: "text-[var(--ct-muted)]" };
// unit squares: present blue, absent burnt orange ("needs a look"), leave and holidays idle
const unitCls: Record<string, string> = { present: "on", absent: "warn" };

// Page frame for a short message with one next step.
function Message({ title, heading, line, action }: { title: string; heading: string; line?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[1240px]">
      <PageHead title={title} />
      <section className="ct-card"><Empty icon="attendance" title={heading} line={line} action={action} className="py-10" /></section>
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
    if (!studentId || !year) return <Message title={t("attendance.title")} heading={t("common.noData")} line={higherWords("Ask the class teacher or the office.", session.school.edition)} />;
    const since = daysAgoIST(15);
    const supabase = await createClient();
    const [att, { data: absData }, { data: corrData }, { data: punchData }, { data: sessData }] = await Promise.all([
      getStudentAttendance(studentId, year.id),
      // students raise lecture corrections on Lectures; here the whole days (and, for families, lectures too)
      (session.role === "guardian"
        ? acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", studentId).eq("status", "absent").gte("on_date", since)
        : acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", studentId).eq("status", "absent").is("period", null).gte("on_date", since))
        .order("on_date", { ascending: false }).limit(60),
      acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note").eq("student_id", studentId).order("created_at", { ascending: false }).limit(30),
      // 0910: punches on the campus's attendance machines (time and machine); school parents see them too, college parents do not
      supabase.rpc("my_machine_punches" as never, { p_student: studentId, p_days: 15 } as never),
      // every lecture or period with the topic taught, and the class average per course (0995)
      supabase.rpc("my_course_sessions" as never, { p_student: studentId } as never),
    ]);
    const punches = ((punchData ?? []) as unknown as { at: string; direction: string | null; machine: string; place_kind: string; outcome: string | null }[]).slice(0, 40);
    await Promise.all([attach(supabase, absData ?? [], "subject_id", "subject", "subject", "name"), attach(supabase, corrData ?? [], "subject_id", "subject", "subject", "name")]);
    const absences = ((absData ?? []) as unknown as (Omit<Absence, "subject"> & { subject: { name: string } | null })[]).map((a) => ({ ...a, subject: a.subject?.name ?? null }));
    const sent = ((corrData ?? []) as unknown as (Omit<Correction, "subject"> & { subject: { name: string } | null })[]).map((c) => ({ ...c, subject: c.subject?.name ?? null }));
    const childName = children.find((c) => c.id === studentId)?.full_name;
    const days = [...att.recent].reverse(); // oldest first, for the squares
    const absentDays = att.recent.filter((r) => r.status === "absent").length;
    return (
      <div className="mx-auto max-w-[1240px]">
        <PageHead title={t("attendance.title")} sub={`${childName ? `${childName} ` : ""}${year.name}`} />
        {session.role === "guardian" && children.length > 1 && (
          <nav className="ct-tabs mb-4" aria-label="Children">
            {children.map((c) => (
              <Link prefetch={false} key={c.id} href={`/dashboard/attendance?child=${c.id}`} className="ct-tab" aria-current={c.id === studentId ? "page" : undefined}>{c.full_name}</Link>
            ))}
          </nav>
        )}
        <div className="grid gap-4 lg:grid-cols-12">
          <Card icon="attendance" title="This year" className="lg:col-span-4">
            <div className="mt-4 flex items-baseline gap-2">
              <span className={`ct-fig text-[32px]${att.total ? "" : " is-zero"}`}>{att.total ? fmtPct(att.pct) : "—"}</span>
              <span className="ct-meta">{att.present}/{att.total} days</span>
            </div>
            <Track pct={att.pct} className="mt-4" />
            <div className="mt-auto pt-4">
              {!att.total ? <span className="ct-meta">Nothing marked yet</span>
                : att.pct < 75 ? <span className="ct-needs">{t("attendance.belowThreshold")}</span>
                : <span className="ct-meta">75% or more</span>}
            </div>
          </Card>
          <Card icon="calendar" title={`Last ${att.recent.length || 30} days`} className="lg:col-span-8"
            right={absentDays ? <span className="ct-meta">{absentDays} absent</span> : undefined}>
            {att.recent.length === 0 ? (
              <div className="ct-meta">No days marked yet</div>
            ) : (
              <>
                <div className="ct-units mt-4" role="img" aria-label={`${att.recent.length - absentDays} days present or off, ${absentDays} absent`}>
                  {days.map((r, i) => <i key={i} className={unitCls[r.status === "late" ? "present" : r.status] ?? ""} title={`${fmtDate(locale, r.on_date, { day: "numeric", month: "short" })}: ${t(`attendance.${r.status === "late" ? "present" : r.status}`)}`} />)}
                </div>
                <ul className="mt-4 grid grid-cols-2 gap-x-6 border-t border-[var(--ct-line)] sm:grid-cols-3">
                  {att.recent.map((r, i) => {
                    const st = r.status === "late" ? "present" : r.status; // only present / absent
                    return (
                      <li key={i} className="flex items-center justify-between border-b border-[var(--ct-line)] py-2">
                        <span className="text-[14px] tabular-nums text-[var(--ct-text)]">{fmtDate(locale, r.on_date, { day: "numeric", month: "short" })}</span>
                        <span className={`ct-status ${statusCls[st] ?? "text-[var(--ct-muted)]"}`}>{t(`attendance.${st}`)}</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Card>
        </div>
        {punches.length > 0 && (
          <Card icon="attendance" title="Machine punches" className="mt-4" right={<span className="ct-meta">Last 15 days</span>}>
            <ul className="mt-3 border-t border-[var(--ct-line)]">
              {punches.map((p, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[var(--ct-line)] py-2 text-[14px]">
                  <span className="tabular-nums text-[var(--ct-text)]">{fmtDate(locale, new Date(p.at), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</span>
                  <span className="text-[var(--ct-text)]">{p.direction === "out" ? "Out" : "In"} · {p.machine}</span>
                  <span className="ct-meta">{p.outcome ?? ""}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <div className="mt-4"><CourseSessions data={sessData as unknown as CourseSessionsData | null} /></div>
        {(absences.length > 0 || sent.length > 0) && <div className="mt-4"><MyCorrections key={studentId} studentId={studentId} absences={absences} sent={sent} parent={session.role === "guardian"} /></div>}
      </div>
    );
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
          <DetailedSectionAttendance students={detail} period={period} sectionLabel={sectionLabel} dateLabel={label} backHref={`/dashboard/attendance?${backQs.toString()}`} />
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-[1240px]">
        <AttendanceAdminControls period={period} date={date} month={month} />
        <PageHead title={t("attendance.title")} sub={label} />
        <AttendanceOverview overview={overview} label={label} hrefForSection={hrefForSection} selectedSection={selectedSection} trend={trend?.days} />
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
  const section = sections.find((s) => s.id === num(sp.section)) ?? sections[0];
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
  await attach(supabase, corrData ?? [], "student_id", "student", "student", "full_name");
  const inbox = ((corrData ?? []) as unknown as (Omit<Correction, "student"> & { by_parent: boolean; student: { full_name: string } | null })[])
    .map((c) => ({ ...c, subject: null, student: c.student?.full_name ?? "" }));
  const initial: Record<number, AttStatus> = {};
  for (const [k, v] of initialMap) if (v !== "holiday") initial[k] = v as AttStatus;
  const summary: Record<number, { pct: number; present: number; total: number }> = {};
  for (const [k, v] of summaryMap) summary[k] = { pct: v.pct, present: v.present, total: v.total };

  return (
    <div className="mx-auto max-w-[1240px]">
      {session.school.higherEd && (
        <p className="mb-3 text-[13px] text-ink-700">Lecture-wise attendance is the register at a {session.school.edition}; exam eligibility counts lectures. This day view is extra.{" "}
          <Link href={`/dashboard/lectures?section=${section.id}`} className="font-medium text-[#2a5ee0] hover:underline">Mark lectures</Link></p>
      )}
      <AttendanceBoard filters={<AttendanceFilters years={scope.years} sections={sections} yearId={yearId} sectionId={section.id} date={date} />} key={`${section.id}-${date}`} sectionId={section.id} yearId={yearId} date={date} roster={roster} initial={initial} summary={summary} onLeave={onLeave} holidayName={holidayName} minimum={minimum} insight={{ daily, streak }} readOnly={!canMark}
        extra={inbox.length > 0 ? <CorrectionsInbox rows={inbox} /> : undefined} />
    </div>
  );
}
