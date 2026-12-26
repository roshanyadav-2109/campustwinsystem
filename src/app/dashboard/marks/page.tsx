import { termsPerYear } from "@/lib/terms-server";
import { AccessBeacon } from "@/components/access-beacon";
import { getDashT } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { Btn, Card, Empty, PageHead } from "@/ui/parts";
import { ExamSwitch } from "@/components/marks/exam-switch";
import { MarksList, type SheetRow } from "@/components/marks/marks-list";
import { markState } from "@/components/marks/state";
import { MarksEntry } from "@/components/marks/marks-entry";
import { MarksApprovals, type PendingMarks } from "@/components/marks/marks-approvals";
import { NewExamButton, type ExamClass } from "@/components/marks/new-exam-button";
import { MarksSheet } from "@/components/marks/marks-sheet";
import { MarksGrid } from "@/components/marks/marks-grid";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { istToday } from "@/lib/clock";
import { fmtDate } from "@/i18n/format";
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
  const { t, locale } = await getDashT();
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
        <Empty icon="exams" title={t("common.noData")} line={t("x.marksNoSubjects")} />
      </div>
    );
  }

  const higherEd = !!session?.school.higherEd, school = session?.school.edition === "school";
  const terms = higherEd ? await termsPerYear() : 2;
  const supabase = await createClient();

  // one exam is opened by its number; where a link carries only that, the exam itself says its class, subject and year
  const examId = num(sp.assessment);
  let at = { section: num(sp.section), subject: num(sp.subject), year: num(sp.year) };
  if (examId && !(at.section && at.subject)) {
    const { data } = await exam(supabase).from("assessment").select("section_id, subject_id, academic_year_id").eq("id", examId).maybeSingle();
    const a = data as { section_id: number; subject_id: number; academic_year_id: number } | null;
    if (a) at = { section: a.section_id, subject: a.subject_id, year: a.academic_year_id };
  }
  const yearId = at.year ?? scope.currentYearId;
  const asked = scope.sections.find((s) => s.id === at.section);
  const section = asked ?? scope.sections[0];
  const meta = scope.sectionMeta.find((m) => m.id === section.id);
  const subjectId = at.subject ?? meta?.subjects[0]?.id ?? scope.subjects[0]?.id ?? 0;
  const wantsSheet = !!asked && (!!examId || sp.view === "grid");

  const assessments = wantsSheet ? await getAssessments(section.id, subjectId, yearId) : [];
  // every exam of the subject at once (a spreadsheet), or one exam at a time
  const gridView = sp.view === "grid" && assessments.length > 1;
  const assessment = assessments.find((a) => a.id === examId) ?? null;

  // ---- the list: every exam of the teacher's classes and subjects this year
  if (!gridView && !assessment) {
    // the office and the exam cell see every class: theirs is read one class at a time
    const oneSection = scope.isAdmin;
    const metas = oneSection ? scope.sectionMeta.filter((m) => m.id === section.id) : scope.sectionMeta;
    const rows = await examRows(metas, yearId);
    const classes: ExamClass[] = [...scope.sectionMeta.reduce((m, x) => {
      const had = m.get(x.classId) ?? { classId: x.classId, className: x.className, subjects: [] };
      for (const s of x.subjects) if (!had.subjects.some((y) => y.id === s.id)) had.subjects.push({ id: s.id, name: s.name });
      return m.set(x.classId, had);
    }, new Map<number, ExamClass>()).values()].filter((c) => c.subjects.length);
    const taught = new Map(metas.flatMap((m) => m.subjects).map((x) => [x.id, { id: x.id, name: x.name }]));
    const labels = scope.sectionMeta.map((m) => ({ id: m.id, label: m.label }));
    return (
      <MarksList rows={rows} years={scope.years} yearId={yearId} sections={labels} sectionId={section.id} oneSection={oneSection}
        subjects={[...taught.values()].sort((a, b) => a.name.localeCompare(b.name))} school={school} today={istToday()}
        tools={<>
          <MarksSheet sections={labels} sectionId={section.id} yearId={yearId} higherEd={higherEd} terms={terms} />
          <NewExamButton classes={classes} classId={asked?.class_id} subjectId={num(sp.subject) ?? undefined} yearId={yearId} higherEd={higherEd} terms={terms} />
        </>} />
    );
  }

  const [sectionRoster, marksMap, repeatersRes] = await Promise.all([
    getSectionStudents(section.id, yearId),
    gridView ? Promise.resolve(new Map()) : assessment ? getAssessmentMarks(assessment.id) : Promise.resolve(new Map()),
    // students of senior sections taking this course again with this section (colleges)
    yearId === scope.currentYearId && subjectId ? supabase.rpc("section_repeaters" as never, { p_section: section.id, p_subject: subjectId } as never) : Promise.resolve({ data: [] }),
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
    const { data: all } = await exam(supabase).from("mark").select("assessment_id, student_id, marks_obtained, is_absent, is_exempt" as "assessment_id").in("assessment_id", assessments.map((a) => a.id));
    for (const m of (all ?? []) as unknown as { assessment_id: number; student_id: number; marks_obtained: number | null; is_absent: boolean; is_exempt: boolean }[])
      (gridInitial[m.assessment_id] ??= {})[m.student_id] = { marks: m.marks_obtained == null ? null : Number(m.marks_obtained), absent: m.is_absent, exempt: !!m.is_exempt };
  }
  // back to the list as it was left: only its own filters are carried, never an address
  const left = new URLSearchParams(typeof sp.back === "string" ? sp.back : "");
  const kept = new URLSearchParams(["year", "section", "subject", "state"].flatMap((k) => { const v = left.get(k); return v ? [[k, v]] : []; }));
  const back = `/dashboard/marks${kept.toString() ? `?${kept.toString()}` : ""}`;

  const classLabel = `${section.class_name}-${section.name}`;
  const sheet = <MarksSheet sections={[{ id: section.id, label: classLabel }]} sectionId={section.id} yearId={yearId} higherEd={higherEd} terms={terms} />;
  const filters = <ExamSwitch exams={assessments} examId={gridView ? null : assessment!.id} sectionId={section.id} subjectId={subjectId} yearId={yearId} />;
  const about: [string, React.ReactNode][] = [[t("common.subject"), scope.subjects.find((x) => x.id === subjectId)?.name], [t("common.class"), classLabel]];
  if (yearId !== scope.currentYearId) about.push([t("common.year"), scope.years.find((y) => y.id === yearId)?.name]);
  return (
    <>
      <AccessBeacon entity="Marks sheet" />
      {gridView ? (
        <MarksGrid filters={filters} key={`${section.id}-${subjectId}`} roster={roster} initial={gridInitial} about={about} back={back} sheet={sheet}
          cols={assessments.map((a) => ({ id: a.id, name: a.name, max: a.max_marks, date: a.assessed_on, state: markState(a.is_published, school ? a.approval : null) }))} />
      ) : assessment && (
        <MarksEntry filters={filters} higherEd={higherEd} key={assessment.id} assessmentId={assessment.id} assessmentName={assessment.name} maxMarks={assessment.max_marks} roster={roster} initial={initial} published={assessment.is_published}
          approval={school ? assessment.approval : null} approvalNote={assessment.approval_note} back={back} sheet={sheet}
          about={[...about, [t("attendance.date"), fmtDate(locale, assessment.assessed_on, { day: "numeric", month: "short", year: "numeric" })]]} />
      )}
    </>
  );
}

// Every exam of these classes and subjects in the year, with how many of its marks are in (a number, AB or EX; saved blanks do not count).
async function examRows(metas: { id: number; label: string; subjects: { id: number; name: string }[] }[], yearId: number): Promise<SheetRow[]> {
  const supabase = await createClient();
  const ids = metas.map((m) => m.id);
  const byId = new Map(metas.map((m) => [m.id, m]));
  const [{ data: exams }, size] = await Promise.all([
    exam(supabase).from("assessment")
      .select("id, name, max_marks, assessed_on, is_published, approval, section_id, subject_id, mark(count)" as "id")
      .in("section_id", ids).eq("academic_year_id", yearId)
      .or("marks_obtained.not.is.null,is_absent.is.true,is_exempt.is.true", { referencedTable: "mark" })
      .order("assessed_on", { ascending: false }).order("id", { ascending: false }).limit(1000),
    (async () => {
      const n = new Map<number, number>();
      for (let from = 0; ; from += 1000) { // the API returns at most 1000 rows at a time
        const { data } = await supabase.from("student_enrollment").select("section_id").in("section_id", ids).eq("academic_year_id", yearId).neq("status", "transferred").order("id").range(from, from + 999);
        for (const e of (data ?? []) as { section_id: number }[]) n.set(e.section_id, (n.get(e.section_id) ?? 0) + 1);
        if ((data ?? []).length < 1000) return n;
      }
    })(),
  ]);
  return ((exams ?? []) as unknown as { id: number; name: string; max_marks: number; assessed_on: string; is_published: boolean; approval: string | null; section_id: number; subject_id: number; mark: { count: number }[] | null }[])
    .flatMap((a) => {
      const m = byId.get(a.section_id), subject = m?.subjects.find((x) => x.id === a.subject_id);
      if (!m || !subject) return []; // another teacher's subject
      const entered = Number(a.mark?.[0]?.count ?? 0);
      return [{ id: a.id, name: a.name, date: a.assessed_on, max: Number(a.max_marks), released: !!a.is_published, approval: (a.approval ?? "draft") as SheetRow["approval"],
        sectionId: m.id, cls: m.label, subjectId: subject.id, subject: subject.name, entered, size: Math.max(size.get(m.id) ?? 0, entered) }];
    });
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
  await attachRows(supabase, marks ?? [], "student_id", "student", "student", "full_name, photo_path, gender");
  const rowsBy = new Map<number, PendingMarks["rows"]>();
  for (const m of (marks ?? []) as unknown as { assessment_id: number; marks_obtained: number | null; grade: string | null; is_absent: boolean; student: { full_name: string; photo_path: string | null; gender: string | null } | null }[]) {
    const value = m.is_absent ? "Absent" : m.marks_obtained != null ? String(Number(m.marks_obtained)) : m.grade ?? "—";
    rowsBy.set(m.assessment_id, [...(rowsBy.get(m.assessment_id) ?? []), { name: m.student?.full_name ?? "—", photo: m.student?.photo_path ?? null, gender: m.student?.gender ?? null, roll: null, value }]);
  }
  return list.map((m) => ({ ...m, rows: (rowsBy.get(m.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)) }));
}
