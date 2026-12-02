import { chosenChildCookie } from "@/lib/chosen-child-server";
import { TrendArrow } from "@/components/ui/status";
import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { fmtDate, fmtMonth } from "@/i18n/format";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ScopeBar } from "@/components/scope-bar";
import { AttendanceBoard } from "@/components/attendance/attendance-board";
import { AttendanceOverview } from "@/components/attendance/attendance-overview";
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
import { MyCorrections, CorrectionsInbox, type Absence, type Correction } from "@/components/courses/attendance-parts";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const str = strParam;
const statusStyle: Record<string, "up" | "down" | "watch" | "flat"> = { present: "up", absent: "down", late: "watch", leave: "flat", holiday: "flat" };
const statusText: Record<"up" | "down" | "watch" | "flat", string> = { up: "text-up", down: "text-down", watch: "text-watch", flat: "text-muted" };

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
    if (!studentId || !year) return <EmptyState title={t("common.noData")} hint={higherWords("If a child is missing or nothing shows, ask the class teacher or the school office. See Who to contact.", session.school.edition)} />;
    const since = daysAgoIST(15);
    const supabase = await createClient();
    const [att, { data: absData }, { data: corrData }] = await Promise.all([
      getStudentAttendance(studentId, year.id),
      // students raise lecture corrections on Lectures; here the whole days (and, for families, lectures too)
      (session.role === "guardian"
        ? acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", studentId).eq("status", "absent").gte("on_date", since)
        : acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", studentId).eq("status", "absent").is("period", null).gte("on_date", since))
        .order("on_date", { ascending: false }).limit(60),
      acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note").eq("student_id", studentId).order("created_at", { ascending: false }).limit(30),
    ]);
    await Promise.all([attach(supabase, absData ?? [], "subject_id", "subject", "subject", "name"), attach(supabase, corrData ?? [], "subject_id", "subject", "subject", "name")]);
    const absences = ((absData ?? []) as unknown as (Omit<Absence, "subject"> & { subject: { name: string } | null })[]).map((a) => ({ ...a, subject: a.subject?.name ?? null }));
    const sent = ((corrData ?? []) as unknown as (Omit<Correction, "subject"> & { subject: { name: string } | null })[]).map((c) => ({ ...c, subject: c.subject?.name ?? null }));
    return (
      <div>
        <PageHeader title={t("attendance.title")} />
        {session.role === "guardian" && children.length > 1 && (
          <div className="seg mb-5 flex flex-wrap gap-2">
            {children.map((c) => (
              <Link prefetch={false} key={c.id} href={`/dashboard/attendance?child=${c.id}`} className={`rounded-sm border px-3 py-1.5 text-[13px] font-medium ${c.id === studentId ? "border-[#0F6CBD] bg-[#EBF3FC] text-[#0F6CBD] font-semibold" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]"}`}>{c.full_name}</Link>
            ))}
          </div>
        )}
        <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
          <Card>
            <CardBody>
              <div className="t-label">{t("attendance.percent")}</div>
              <div className="mt-1 flex items-center gap-2 text-[38px] font-bold leading-none tabular text-ink-900">{att.pct}%<TrendArrow tone={att.pct < 75 ? "down" : "up"} size={24} /></div>
              <div className="mt-1 text-[13px] text-ink-500">{att.present} / {att.total} {t("attendance.present").toLowerCase()}</div>
              {att.pct < 75 && <div className="mt-3 text-[12px] font-medium text-down">{t("attendance.belowThreshold")}</div>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={year.name} />
            <CardBody className="pt-2">
              <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {att.recent.map((r, i) => {
                  const st = r.status === "late" ? "present" : r.status; // only present / absent
                  return (
                    <li key={i} className="flex items-center justify-between rounded-sm border border-hair px-2.5 py-1.5">
                      <span className="text-[13px] tabular text-ink-700">{fmtDate(locale, r.on_date, { day: "numeric", month: "short" })}</span>
                      <span className={`text-[12px] font-medium ${statusText[statusStyle[st]]}`}>{t(`attendance.${st}`)}</span>
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>
        </div>
        {(absences.length > 0 || sent.length > 0) && <div className="mt-5"><MyCorrections key={studentId} studentId={studentId} absences={absences} sent={sent} parent={session.role === "guardian"} /></div>}
      </div>
    );
  }

  // ---- Principal / Office: aggregate attendance (no per-pupil board) ----
  // Both see the day/month overview; the PRINCIPAL can also drill into a
  // section for per-student detail.
  if (session.seesAll) {
    const year = await getCurrentYear();
    if (!year) return (<div><PageHeader title={t("attendance.title")} /><EmptyState title={higherWords("No school year is open yet", session.school.edition)} hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. See Who to contact." /></div>);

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

    const overview = await getAttendanceOverview(start, end, year.id);
    // the principal and the head of the institution can open any class from the overview (read)
    const isPrincipal = session.staffRole === "principal" || session.staffRole === "management";
    const selectedSection = isPrincipal ? num(sp.section) : null;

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
      <div>
        <PageHeader title={t("attendance.title")} />
        <AttendanceAdminControls period={period} date={date} month={month} />
        <AttendanceOverview overview={overview} label={label} hrefForSection={hrefForSection} selectedSection={selectedSection} />
      </div>
    );
  }

  // ---- Teachers: mark (own class) or read-only (subject sections) ----
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return (<div><PageHeader title={t("attendance.title")} /><EmptyState art="no-sections" title={t("common.noData")} hint={t("x.attNoSections")} /></div>);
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
  const [roster, initialMap, summaryMap, onLeave, holidayName, { data: corrData }] = await Promise.all([
    getSectionStudents(section.id, yearId),
    getDateAttendance(section.id, date),
    getSectionAttendanceSummary(section.id, yearId),
    getApprovedLeaveIds(section.id, date),
    getHolidayFor(section.id, date),
    // whole-day corrections asked by students or parents, for the class teacher (lecture ones are on Lectures)
    canMark
      ? acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note, by_parent").eq("section_id", section.id).eq("status", "pending").is("period", null).order("created_at").limit(100)
      : Promise.resolve({ data: [] }),
  ]);
  await attach(supabase, corrData ?? [], "student_id", "student", "student", "full_name");
  const inbox = ((corrData ?? []) as unknown as (Omit<Correction, "student"> & { by_parent: boolean; student: { full_name: string } | null })[])
    .map((c) => ({ ...c, subject: null, student: `${c.student?.full_name ?? ""}${c.by_parent ? " (asked by the parent)" : ""}` }));
  const initial: Record<number, AttStatus> = {};
  for (const [k, v] of initialMap) if (v !== "holiday") initial[k] = v as AttStatus;
  const summary: Record<number, { pct: number; present: number; total: number }> = {};
  for (const [k, v] of summaryMap) summary[k] = { pct: v.pct, present: v.present, total: v.total };

  return (
    <div>
      <PageHeader title={t("attendance.title")}
        description={canMark ? undefined : t("x.attViewOnly")} />
      <ScopeBar years={scope.years} sections={sections} yearId={yearId} sectionId={section.id} date={date} />
      {inbox.length > 0 && <div className="mb-4"><CorrectionsInbox rows={inbox} /></div>}
      <AttendanceBoard key={`${section.id}-${date}`} sectionId={section.id} yearId={yearId} date={date} roster={roster} initial={initial} summary={summary} onLeave={onLeave} holidayName={holidayName} readOnly={!canMark} />
    </div>
  );
}
