import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { StudentMarks } from "@/components/student/marks";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { getSectionAnalytics, getClassAnalytics, getExamAnalytics, getScopeExams, getStudentProgress, getStudentStanding, getMyChildren } from "@/lib/data/analytics";

import { ProgressFilters } from "@/components/teacher/progress-filters";
import { ProgressClass, ProgressExam } from "@/components/teacher/progress-class";
import { ProgressStudent } from "@/components/teacher/progress-student";
import { Empty, PageHead, Tabs } from "@/ui/parts";
import { ProgressRecent, type RecentRow } from "@/components/teacher/progress-recent";
import { createClient } from "@/lib/supabase/server";
import { isExams } from "@/lib/roles";
import { numParam, strParam } from "@/lib/utils";
import { guardTab, roleCanOpen } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const str = strParam;

export default async function ProgressPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/progress");
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;
  const { t } = await getDashT();

  // ---- Owner view (student / guardian): their own continuous record ----------
  if (session.role === "student" || session.role === "guardian") {
    let studentId = session.studentId;
    let children: { id: number; full_name: string; admission_no: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      { const asked = num(sp.child) ?? await chosenChildCookie(); studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null; }
    }
    if (!studentId) return <div><PageHead title={t(session.role === "guardian" ? "nav.childProgress" : "nav.myProgress")} /><p>{t("progress.noMarks")}</p></div>;
    const curYear = await getCurrentYear();
    // Session chooser: "lifetime" (full history), or a specific academic year.
    const sessionParam = typeof sp.session === "string" ? sp.session : undefined;
    const lifetime = sessionParam === "lifetime";
    const selectedYearId = lifetime ? null : (num(sessionParam) ?? curYear?.id ?? null);
    const standingYearId = selectedYearId ?? curYear?.id ?? null;
    const [data, standing] = await Promise.all([
      getStudentProgress(studentId, selectedYearId, { schoolId: session.schoolId }),
      standingYearId ? getStudentStanding(studentId, standingYearId) : Promise.resolve(null),
    ]);
    const child = children.find((c) => c.id === studentId);
    // this year stands in the filter even before its first marks
    const years = data.years.map((y) => ({ value: String(y.yearId), label: y.yearName, current: y.yearId === curYear?.id }));
    if (curYear && !years.some((y) => y.current)) years.unshift({ value: String(curYear.id), label: curYear.name, current: true });
    return (
      <StudentMarks key={`${studentId}-${selectedYearId ?? "all"}`} title={child ? `Marks of ${child.full_name}` : t("nav.myProgress")} data={data} standing={standing}
        year={selectedYearId ? String(selectedYearId) : "lifetime"} years={years} family={children.map((c) => ({ id: c.id, name: c.full_name }))} studentId={studentId} />
    );
  }

  // ---- Staff view: section / class analytics, scoped by allotment -------------
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return <div><PageHead title={t("progress.title")} /><Empty art="no-students" icon="exams" title={scope.isAdmin ? t("progress.noMarks") : "No classes yet"} line={scope.isAdmin ? t("x.progNoSections") : "They show once the office gives you a class."} /></div>;
  }

  // 1143: "Last 30 days": who is falling behind. For teachers, heads and the exams office; not for a finance head.
  const mayRecent = !!session.seesAll || isExams(session) || scope.sectionMeta.some((s) => s.isClassTeacher || s.subjects.length > 0) && !scope.isAdmin;
  const recent = mayRecent && sp.view === "recent";
  const tabs = mayRecent && <Tabs label="Progress views" items={[{ href: "/dashboard/progress", label: "Marks", active: !recent }, { href: "/dashboard/progress?view=recent", label: "Last 30 days", active: recent }]} />;
  if (recent) {
    const sec = scope.sectionMeta.find((s) => s.id === num(sp.section)) ?? scope.sectionMeta.find((s) => !scope.isAdmin && s.id === scope.classSectionId) ?? scope.sectionMeta[0];
    const whole = scope.isAdmin || sec.isClassTeacher;   // otherwise only their own subjects
    const subject = sec.subjects.find((s) => s.id === num(sp.subject)) ?? (whole ? null : sec.subjects[0] ?? null);
    const supabase = await createClient();
    const { data, error } = whole || subject ? await supabase.rpc("class_activity" as never, { p_section: sec.id, p_subject: subject?.id ?? null } as never) : { data: [], error: null };
    return (
      <div>
        <PageHead title={t("progress.title")} />
        {tabs}
        <ProgressRecent key={`${sec.id}-${subject?.id ?? 0}`} rows={(data ?? []) as unknown as RecentRow[]} failed={!!error} sectionId={sec.id} subjectId={subject?.id ?? null} whole={whole} higherEd={!!session.school.higherEd} minimum={await attendanceMinimum()}
          sections={scope.sectionMeta.map((s) => ({ id: s.id, name: s.label }))} subjects={sec.subjects.map((s) => ({ id: s.id, name: s.name }))} />
      </div>
    );
  }

  const yearId = num(sp.year) ?? scope.currentYearId;

  const classId = num(sp.class);
  const level: "class" | "section" = classId ? "class" : "section";
  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections.find((s) => !scope.isAdmin && s.id === scope.classSectionId) ?? scope.sections[0]; // a class teacher's own class first
  const cls = classId ? (scope.classes.find((c) => c.id === classId) ?? scope.classes[0]) : null;
  const scopeId = level === "class" && cls ? cls.id : section.id;

  // Sections that the current scope covers (all of a class, or one section).
  const scopeSectionIds = level === "class" && cls
    ? scope.sections.filter((s) => s.class_id === cls.id).map((s) => s.id)
    : [section.id];

  // Filters carry over across scope changes; keep a chosen subject/exam only when
  // it still exists in the new scope, otherwise fall back to "All".
  const availableSubjects = level === "class" && cls
    ? (scope.subjectsByClass[cls.id] ?? scope.subjects)
    : (scope.sectionMeta.find((s) => s.id === section.id)?.subjects ?? []);
  const wantSubject = num(sp.subject);
  const subjectId = wantSubject != null && availableSubjects.some((s) => s.id === wantSubject) ? wantSubject : null;
  const subjectName = subjectId ? scope.subjects.find((s) => s.id === subjectId)?.name ?? null : null;

  // Exam options for the scope (all subjects, or the chosen subject), and the
  // students in the scope (one section, or every section of the class) for the
  // Student picker. Neither needs the other, so both are fetched at once.
  const [exams, scopeRoster] = await Promise.all([
    getScopeExams(scopeSectionIds, subjectId, yearId),
    level === "class" && cls
      ? Promise.all(scopeSectionIds.map((id) => getSectionStudents(id, yearId)))
          .then((lists) => lists.flat().sort((a, b) => a.name.localeCompare(b.name)))
      : getSectionStudents(section.id, yearId),
  ]);
  const wantExam = str(sp.exam);
  const examName = wantExam && exams.some((e) => e.name === wantExam) ? wantExam : null;
  const wantStudent = num(sp.studentId);
  const studentId = wantStudent != null && scopeRoster.some((s) => s.id === wantStudent) ? wantStudent : null;

  // one set of screens for everybody on the staff; the filters offer what each may see
  const higherEd = !!session.school.higherEd;
  if (studentId) {
    const [data, standing] = await Promise.all([getStudentProgress(studentId), getStudentStanding(studentId, yearId)]);
    const qs = new URLSearchParams({ year: String(yearId), ...(level === "class" && cls ? { class: String(cls.id) } : { section: String(section.id) }), ...(subjectId ? { subject: String(subjectId) } : {}) });
    const profile = roleCanOpen(session.navRole, "/dashboard/students", session.school.modules, session.school.edition, session.accessTypes) ? `/dashboard/students/${studentId}` : null;
    return <ProgressStudent key={studentId} data={data} standing={standing} back={{ href: `/dashboard/progress?${qs.toString()}`, label: "Progress" }} profile={profile} higherEd={higherEd} />;
  }
  const bar = (
    <ProgressFilters years={scope.years} classes={scope.classes} sectionMeta={scope.sectionMeta} subjects={availableSubjects} exams={exams.map((e) => e.name)} examName={examName}
      students={scopeRoster.map((s) => ({ id: s.id, name: s.name }))} yearId={yearId} classId={level === "class" && cls ? cls.id : section.class_id} sectionId={level === "class" ? null : section.id} subjectId={subjectId} higherEd={higherEd} />
  );
  if (examName) {
    const d = await getExamAnalytics(scopeSectionIds, subjectId, yearId, examName);
    return <>{tabs}<ProgressExam examName={examName} subjectName={subjectName} average={d.average} count={d.count} distribution={d.distribution} sectionComparison={d.sectionComparison} higherEd={higherEd} filters={bar}
      top={d.sectionComparison.length > 1 ? d.topPerformers : d.topPerformers.map((x) => ({ student_name: x.student_name, photo: x.photo, gender: x.gender, avg_percent: x.avg_percent }))} /></>;
  }
  const roster = scopeRoster.map((s) => ({ id: s.id, name: s.name, roll: s.roll, photo: s.photo, gender: s.gender }));
  const k = `${level}-${scopeId}-${subjectId ?? 0}-${yearId}`;
  if (level === "class" && cls) {
    const d = await getClassAnalytics(cls.id, scopeSectionIds, yearId, subjectId);
    return <>{tabs}<ProgressClass key={k} subjectAverages={d.subjectAverages} distribution={d.distribution} sectionComparison={d.sectionComparison} top={d.topPerformers} help={d.needsSupport} roster={roster} subjectName={subjectName} higherEd={higherEd} filters={bar} /></>;
  }
  const d = await getSectionAnalytics(section.id, section.class_id, yearId, subjectId);
  return <>{tabs}<ProgressClass key={k} subjectAverages={d.subjectAverages} distribution={d.distribution} termTrend={d.termTrend} top={d.topPerformers} help={d.needsSupport} roster={roster} subjectName={subjectName} higherEd={higherEd} filters={bar}
    sectionComparison={d.sectionComparison.map((x) => ({ name: x.section_name, avg: Math.round(Number(x.avg_percent) * 10) / 10 }))} /></>;
}
