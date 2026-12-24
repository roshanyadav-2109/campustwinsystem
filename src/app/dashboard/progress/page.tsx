import { chosenChildCookie } from "@/lib/chosen-child-server";
import { ArrowRightIcon } from "@/components/icons";
import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { FilterBar } from "@/components/progress/filter-bar";
import { StudentProgressView } from "@/components/progress/student-progress-view";
import { SessionChooser } from "@/components/progress/session-chooser";
import { SectionAnalyticsView } from "@/components/progress/section-analytics-view";
import { ClassAnalyticsView } from "@/components/progress/class-analytics-view";
import { ExamAnalyticsView } from "@/components/progress/exam-analytics-view";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { getSectionAnalytics, getClassAnalytics, getExamAnalytics, getScopeExams, getStudentProgress, getStudentStanding, getMyChildren } from "@/lib/data/analytics";

import { ProgressFilters } from "@/components/teacher/progress-filters";
import { ProgressClass, ProgressExam } from "@/components/teacher/progress-class";
import { ProgressStudent } from "@/components/teacher/progress-student";
import { Empty, PageHead } from "@/ui/parts";
import { numParam, strParam, cn } from "@/lib/utils";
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
    if (!studentId) return <EmptyState art="no-marks" title={t("progress.noMarks")} />;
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
    return (
      <div>
        <SessionChooser
          years={data.years}
          active={lifetime ? "lifetime" : String(selectedYearId ?? "lifetime")}
          lifetimeLabel={t("progress.lifetime")}
          childId={session.role === "guardian" ? studentId : undefined}
          leading={session.role === "guardian" && children.length > 1
            ? children.map((c) => {
                const active = c.id === studentId;
                return (
                  <Link prefetch={false} key={c.id} href={`/dashboard/progress?child=${c.id}`}
                    className={cn("rounded-sm border px-3 py-1.5 text-[13px] font-medium transition-colors",
                      active ? "border-[#2a5ee0] bg-[#f4f5f5] text-[#2a5ee0] font-semibold" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]")}>
                    {c.full_name}
                  </Link>
                );
              })
            : undefined}
        />
        <StudentProgressView data={data} standing={standing} />
      </div>
    );
  }

  // ---- Staff view: section / class analytics, scoped by allotment -------------
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    if (!scope.isAdmin) return <div><PageHead title={t("progress.title")} /><Empty icon="exams" title="No classes yet" line="They show once the office gives you a class." /></div>;
    return (
      <div>
        <PageHeader title={t("progress.title")} />
        <EmptyState art="no-sections" title={t("progress.noMarks")} hint={t("x.progNoSections")} />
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

  // teachers: their own screens. The office, heads and the exam cell keep the ones below.
  if (!scope.isAdmin) {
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
      return <ProgressExam examName={examName} subjectName={subjectName} average={d.average} count={d.count} distribution={d.distribution} sectionComparison={d.sectionComparison} higherEd={higherEd} filters={bar}
        top={d.sectionComparison.length > 1 ? d.topPerformers : d.topPerformers.map((x) => ({ student_name: x.student_name, avg_percent: x.avg_percent }))} />;
    }
    const roster = scopeRoster.map((s) => ({ id: s.id, name: s.name, roll: s.roll }));
    const k = `${level}-${scopeId}-${subjectId ?? 0}-${yearId}`;
    if (level === "class" && cls) {
      const d = await getClassAnalytics(cls.id, scopeSectionIds, yearId, subjectId);
      return <ProgressClass key={k} subjectAverages={d.subjectAverages} distribution={d.distribution} sectionComparison={d.sectionComparison} top={d.topPerformers} help={d.needsSupport} roster={roster} subjectName={subjectName} higherEd={higherEd} filters={bar} />;
    }
    const d = await getSectionAnalytics(section.id, section.class_id, yearId, subjectId);
    return <ProgressClass key={k} subjectAverages={d.subjectAverages} distribution={d.distribution} termTrend={d.termTrend} top={d.topPerformers} help={d.needsSupport} roster={roster} subjectName={subjectName} higherEd={higherEd} filters={bar}
      sectionComparison={d.sectionComparison.map((x) => ({ name: x.section_name, avg: Math.round(Number(x.avg_percent) * 10) / 10 }))} />;
  }

  const filters = (
    <FilterBar years={scope.years} classes={scope.classes} sectionMeta={scope.sectionMeta} subjects={scope.subjects} subjectsByClass={scope.subjectsByClass}
      exams={exams.map((e) => e.name)} examName={examName}
      students={scopeRoster.map((s) => ({ id: s.id, name: s.name }))} studentId={studentId}
      yearId={yearId} level={level} scopeId={scopeId} subjectId={subjectId} />
  );

  // One pupil's record — works from any scope (section or whole class).
  if (studentId) {
    const [data, standing] = await Promise.all([
      getStudentProgress(studentId),
      getStudentStanding(studentId, yearId),
    ]);
    const backQs = new URLSearchParams({ year: String(yearId) });
    if (level === "class" && cls) backQs.set("class", String(cls.id)); else backQs.set("section", String(section.id));
    if (subjectId) backQs.set("subject", String(subjectId));
    const backLabel = level === "class" && cls ? `${t("common.class")} ${cls.name}` : `${section.class_name}-${section.name}`;
    return (
      <div>
        <PageHeader title={t("progress.title")}
          description={data.student ? `${data.student.full_name} ${data.student.admission_no}` : undefined} />
        {filters}
        <Link prefetch={false} href={`/dashboard/progress?${backQs.toString()}`} className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-[#2a5ee0] hover:underline">
          <ArrowRightIcon size={14} className="rotate-180" /> {backLabel}
        </Link>
        <StudentProgressView data={data} standing={standing} />
      </div>
    );
  }

  // Exam-scoped view: one exam across the scope (optionally one subject).
  if (examName) {
    const data = await getExamAnalytics(scopeSectionIds, subjectId, yearId, examName);
    return (
      <div>
        <PageHeader title={t("progress.title")} />
        {filters}
        <ExamAnalyticsView data={data} examName={examName} subjectName={subjectName} />
      </div>
    );
  }

  // Whole-class view: aggregate all sections + section-vs-section comparison
  if (level === "class" && cls) {
    const sectionIds = scopeSectionIds;
    const data = await getClassAnalytics(cls.id, sectionIds, yearId, subjectId);
    return (
      <div>
        <PageHeader title={t("progress.title")} />
        {filters}
        <ClassAnalyticsView data={data} subjectName={subjectName} />
      </div>
    );
  }

  const analytics = await getSectionAnalytics(section.id, section.class_id, yearId, subjectId);

  return (
    <div>
      <PageHeader title={t("progress.title")} />
      {filters}
      <SectionAnalyticsView data={analytics} roster={scopeRoster} subjectName={subjectName} />
    </div>
  );
}
