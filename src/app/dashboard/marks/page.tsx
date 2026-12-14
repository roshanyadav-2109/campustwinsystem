import { AccessBeacon } from "@/components/access-beacon";
import { getDashT } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { Btn, BtnRow, Card, Empty, PageHead } from "@/ui/parts";
import { MarksScopeBar } from "@/components/marks/marks-scope-bar";
import { MarksEntry } from "@/components/marks/marks-entry";
import { MarksApprovals, type PendingMarks } from "@/components/marks/marks-approvals";
import { NewExamButton } from "@/components/marks/new-exam-button";
import { MarksSheet } from "@/components/marks/marks-sheet";
import { MarksGrid } from "@/components/marks/marks-grid";
import Link from "@/components/ui/hover-link";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";
import { attachRows, exam } from "@/lib/exam-db";
import { getAssessments, getAssessmentMarks } from "@/lib/data/marks";

import { numParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;

export default async function MarksPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/marks");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getDashT();
  const session = await getSession();

  // Schools (0252): the principal approves marks before students and parents see them.
  if (session?.staffRole === "principal" && session.school.edition === "school") {
    const items = await pendingMarks();
    return (
      <div className="flex flex-col gap-4">
        <PageHead title="Marks for approval" />
        <MarksApprovals items={items} />
      </div>
    );
  }
  // The Principal is view-only for marks elsewhere; teachers enter and release.
  if (session?.staffRole === "principal") {
    return (
      <div className="flex flex-col gap-4">
        <PageHead title={t("marks.title")} />
        <Card>
          <Empty icon="exams" title="For teachers and office" line="See marks under Progress."
            action={<Btn href="/dashboard/progress">Progress</Btn>} />
        </Card>
      </div>
    );
  }

  const scope = await getStaffScope();

  if (!scope.sections.length || !scope.subjects.length || !scope.currentYearId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHead title={t("marks.title")} />
        <Card><Empty icon="exams" title={t("common.noData")} line={t("x.marksNoSubjects")} /></Card>
      </div>
    );
  }

  const yearId = num(sp.year) ?? scope.currentYearId;
  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections[0];
  const meta = scope.sectionMeta.find((m) => m.id === section.id);
  const subjectId = num(sp.subject) ?? meta?.subjects[0]?.id ?? scope.subjects[0]?.id ?? 0;

  const assessments = await getAssessments(section.id, subjectId, yearId);
  // assessments are ordered chronologically; default to the most recent.
  const assessmentId = num(sp.assessment) ?? assessments.at(-1)?.id ?? null;
  // every exam of the subject at once (a spreadsheet), or one exam at a time
  const gridView = sp.view === "grid" && assessments.length > 1;
  const assessment = assessments.find((a) => a.id === assessmentId) ?? null;

  const [sectionRoster, marksMap, repeatersRes] = await Promise.all([
    getSectionStudents(section.id, yearId),
    gridView ? Promise.resolve(new Map()) : assessment ? getAssessmentMarks(assessment.id) : Promise.resolve(new Map()),
    // students of senior sections taking this course again with this section (colleges)
    yearId === scope.currentYearId && subjectId ? (await createClient()).rpc("section_repeaters" as never, { p_section: section.id, p_subject: subjectId } as never) : Promise.resolve({ data: [] }),
  ]);
  const repeaters = ((repeatersRes.data ?? []) as unknown as { student_id: number; student_name: string; admission_no: string; own_section: string | null }[])
    .filter((r) => !sectionRoster.some((s) => s.id === r.student_id))
    .map((r) => ({ id: r.student_id, name: `${r.student_name} (taking again${r.own_section ? `, ${r.own_section}` : ""})`, admissionNo: r.admission_no, roll: null as number | null }));
  const roster = [...sectionRoster, ...repeaters];
  const initial: Record<number, { marks: number | null; absent: boolean; exempt?: boolean }> = {};
  for (const [k, v] of marksMap) initial[k] = v;
  // the grid: every exam's marks in one read
  const gridInitial: Record<number, Record<number, { marks: number | null; absent: boolean; exempt: boolean }>> = {};
  if (gridView) {
    const { data: all } = await exam(await createClient()).from("mark").select("assessment_id, student_id, marks_obtained, is_absent, is_exempt" as "assessment_id").in("assessment_id", assessments.map((a) => a.id));
    for (const m of (all ?? []) as unknown as { assessment_id: number; student_id: number; marks_obtained: number | null; is_absent: boolean; is_exempt: boolean }[])
      (gridInitial[m.assessment_id] ??= {})[m.student_id] = { marks: m.marks_obtained == null ? null : Number(m.marks_obtained), absent: m.is_absent, exempt: !!m.is_exempt };
  }
  const viewHref = (grid: boolean) => {
    const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && k !== "view" ? [[k, v]] : [])));
    if (grid) q.set("view", "grid");
    return `/dashboard/marks?${q.toString()}`;
  };
  const school = session?.school.edition === "school";

  const tools = subjectId ? <NewExamButton classId={section.class_id} subjectId={subjectId} yearId={yearId} className={section.class_name} higherEd={!!session?.school.higherEd} /> : null;
  const side = <MarksSheet sectionId={section.id} sectionLabel={`${section.class_name}-${section.name}`} yearId={yearId} higherEd={!!session?.school.higherEd} />;

  const filters = (
    <MarksScopeBar years={scope.years} sectionMeta={scope.sectionMeta} assessments={assessments}
          yearId={yearId} sectionId={section.id} subjectId={subjectId} assessmentId={assessmentId}
          right={assessments.length > 1 ? (
            <nav className="ct-seg" aria-label="Marks view">
              <Link href={viewHref(false)} aria-current={!gridView ? "page" : undefined}>One exam</Link>
              <Link href={viewHref(true)} aria-current={gridView ? "page" : undefined}>All exams <span className="ml-1 tabular-nums text-[var(--ct-muted)]">{assessments.length}</span></Link>
            </nav>
          ) : undefined} />
  );
  return (
    <div>
      <AccessBeacon entity="Marks sheet" />
      {/* filters sit under the title (Semrush order); the title lives in the views below */}
      {gridView ? (
        <MarksGrid filters={filters} key={`${section.id}-${subjectId}`} roster={roster} initial={gridInitial} tools={tools} side={side}
          cols={assessments.map((a) => ({ id: a.id, name: a.name, max: a.max_marks, date: a.assessed_on, status: a.is_published ? "Released" : school && a.approval === "submitted" ? "With principal" : null }))} />
      ) : assessment ? (
        <MarksEntry filters={filters} key={assessment.id} assessmentId={assessment.id} assessmentName={assessment.name} maxMarks={assessment.max_marks} roster={roster} initial={initial} published={assessment.is_published}
          approval={session?.school.edition === "school" ? assessment.approval : null} approvalNote={assessment.approval_note} tools={tools} side={side} />
      ) : (
        <div className="flex flex-col gap-4">
          <PageHead title={t("marks.title")}>{tools && <BtnRow>{tools}</BtnRow>}</PageHead>
          {filters}
          <div className="grid items-start gap-4 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8"><Card><Empty icon="exams" title="No exam chosen" line={t("marks.pickAssessment")} /></Card></div>
            <div className="flex lg:col-span-4">{side}</div>
          </div>
        </div>
      )}
    </div>
  );
}

// Marks waiting for the principal, with each student's marks for a quick look.
async function pendingMarks(): Promise<PendingMarks[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("marks_for_approval" as never);
  const list = (data ?? []) as Omit<PendingMarks, "rows">[] & { section_id?: number }[];
  if (!list.length) return [];
  const ids = list.map((m) => m.id);
  const { data: marks } = await exam(supabase).from("mark")
    .select("assessment_id, student_id, marks_obtained, grade, is_absent")
    .in("assessment_id", ids);
  await attachRows(supabase, marks ?? [], "student_id", "student", "student", "full_name");
  const rowsBy = new Map<number, PendingMarks["rows"]>();
  for (const m of (marks ?? []) as unknown as { assessment_id: number; marks_obtained: number | null; grade: string | null; is_absent: boolean; student: { full_name: string } | null }[]) {
    const value = m.is_absent ? "Absent" : m.marks_obtained != null ? String(Number(m.marks_obtained)) : m.grade ?? "—";
    rowsBy.set(m.assessment_id, [...(rowsBy.get(m.assessment_id) ?? []), { name: m.student?.full_name ?? "—", roll: null, value }]);
  }
  return list.map((m) => ({ ...m, rows: (rowsBy.get(m.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)) }));
}
