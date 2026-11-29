import { AccessBeacon } from "@/components/access-beacon";
import { getT } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { MarksScopeBar } from "@/components/marks/marks-scope-bar";
import { MarksEntry } from "@/components/marks/marks-entry";
import { NewExamButton } from "@/components/marks/new-exam-button";
import { MarksSheet } from "@/components/marks/marks-sheet";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";
import { getAssessments, getAssessmentMarks } from "@/lib/data/marks";

import { numParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;

export default async function MarksPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/marks");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getT();
  const session = await getSession();

  // The Principal is view-only for marks; office and teachers may enter/release.
  if (session?.staffRole === "principal") {
    return (
      <div>
        <PageHeader title={t("marks.title")} />
        <EmptyState art="marks-office-only" title={t("x.marksPrincipalTitle")} hint={t("x.marksPrincipalHint")} />
      </div>
    );
  }

  const scope = await getStaffScope();

  if (!scope.sections.length || !scope.subjects.length || !scope.currentYearId) {
    return (<div><PageHeader title={t("marks.title")} /><EmptyState art="no-sections" title={t("common.noData")} hint={t("x.marksNoSubjects")} /></div>);
  }

  const yearId = num(sp.year) ?? scope.currentYearId;
  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections[0];
  const meta = scope.sectionMeta.find((m) => m.id === section.id);
  const subjectId = num(sp.subject) ?? meta?.subjects[0]?.id ?? scope.subjects[0]?.id ?? 0;

  const assessments = await getAssessments(section.id, subjectId, yearId);
  // assessments are ordered chronologically; default to the most recent.
  const assessmentId = num(sp.assessment) ?? assessments.at(-1)?.id ?? null;
  const assessment = assessments.find((a) => a.id === assessmentId) ?? null;

  const [sectionRoster, marksMap, repeatersRes] = await Promise.all([
    getSectionStudents(section.id, yearId),
    assessment ? getAssessmentMarks(assessment.id) : Promise.resolve(new Map()),
    // students of senior sections taking this course again with this section (colleges)
    yearId === scope.currentYearId && subjectId ? (await createClient()).rpc("section_repeaters" as never, { p_section: section.id, p_subject: subjectId } as never) : Promise.resolve({ data: [] }),
  ]);
  const repeaters = ((repeatersRes.data ?? []) as unknown as { student_id: number; student_name: string; admission_no: string; own_section: string | null }[])
    .filter((r) => !sectionRoster.some((s) => s.id === r.student_id))
    .map((r) => ({ id: r.student_id, name: `${r.student_name} (taking again${r.own_section ? `, ${r.own_section}` : ""})`, admissionNo: r.admission_no, roll: null as number | null }));
  const roster = [...sectionRoster, ...repeaters];
  const initial: Record<number, { marks: number | null; absent: boolean; exempt?: boolean }> = {};
  for (const [k, v] of marksMap) initial[k] = v;

  return (
    <div>
      <AccessBeacon entity="Marks sheet" />
      <PageHeader title={t("marks.title")} />
      <MarksScopeBar years={scope.years} sectionMeta={scope.sectionMeta} assessments={assessments}
        yearId={yearId} sectionId={section.id} subjectId={subjectId} assessmentId={assessmentId} />
      {subjectId ? <NewExamButton classId={section.class_id} subjectId={subjectId} yearId={yearId} className={section.class_name} /> : null}
      {assessment ? (
        <MarksEntry key={assessment.id} assessmentId={assessment.id} assessmentName={assessment.name} maxMarks={assessment.max_marks} roster={roster} initial={initial} published={assessment.is_published} />
      ) : (
        <EmptyState art="no-marks" title={t("marks.pickAssessment")} />
      )}
      <MarksSheet sectionId={section.id} sectionLabel={`${section.class_name}-${section.name}`} yearId={yearId} />
    </div>
  );
}
