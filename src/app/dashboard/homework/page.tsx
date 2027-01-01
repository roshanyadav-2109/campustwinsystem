import { termsPerYear } from "@/lib/terms-server";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getSession, getCurrentYear } from "@/lib/session";
import { FactBlocks, Facts, PanelButton, Records, type RecordRow } from "@/components/student/record-list";
import { Figures, num } from "@/components/lead/parts";
import { Bar } from "@/ui/kit";
import { Empty, PageHead } from "@/ui/parts";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { getNames, getStudentSection, untyped } from "@/lib/data/schedule";
import {
  listHomework, getHomework, getSubmissionCounts, getSectionSizes, getHomeworkSubmissions, getStudentSubmissions,
  schoolTodayISO, type HomeworkRow,
} from "@/lib/data/homework";
import { HomeworkFilters } from "@/components/homework/homework-filters";
import { HomeworkForm, HomeworkOwnerActions, type FormSection } from "@/components/homework/homework-form";
import { SendHomeworkMarks, type MarksForm } from "@/components/homework/send-marks";
import { SubmissionRoster, type RosterEntry } from "@/components/homework/submission-roster";
import { StudentHomework, type HomeworkItem } from "@/components/student/homework";
import { fmtDay, fmtMarks } from "@/components/homework/shared";
import { numParam } from "@/lib/utils";
import { getFilePolicy, listFilesMany, listHomeworkFiles, type HomeworkFile } from "@/lib/files/homework-files";
import { FileList, FileUploader, type ShownFile } from "@/components/homework/files";

const shown = (f: HomeworkFile): ShownFile => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, can_remove: f.can_remove, removed: f.removed });
import { guardTab } from "@/lib/access";
import { StaffName } from "@/ui/student-name";
import { SubjectMark } from "@/phone/subject";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/homework";
const TITLE_SCHOOL = "Homework";

const notSetUp = <div><PageHead title={TITLE_SCHOOL} /><Empty art="not-set-up" icon="calendar" title="Homework is not set up yet" line="Your office is setting this up. Check back soon." /></div>;

export default async function HomeworkPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;
  // colleges and universities call it "Assignments"
  const TITLE = session.school.higherEd ? "Assignments" : TITLE_SCHOOL;
  const year = await getCurrentYear();
  const today = schoolTodayISO();

  // ---- Student / guardian: what is due and what is done ----
  if (session.role === "student" || session.role === "guardian") {
    let studentId = session.studentId;
    let children: { id: number; full_name: string; admission_no: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      const asked = numParam(sp.child) ?? await chosenChildCookie();
      studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null;
    }
    if (!studentId || !year) return (<div><PageHead title={TITLE} /><p>{session.school.higherEd ? "No assignments yet." : "No homework yet."}</p></div>);
    const view = { title: TITLE, higherEd: session.school.higherEd, parent: session.role === "guardian", studentId, family: children.map((c) => ({ id: c.id, name: c.full_name })) };

    const section = await getStudentSection(studentId, year.id);
    if (!section) return <StudentHomework key={studentId} {...view} noClass items={[]} policy={null} />;

    const list = await listHomework({ yearId: year.id, sectionIds: [section.id] });
    if (list.missing) return notSetUp;
    const [subs, names, fileMap, policy] = await Promise.all([
      getStudentSubmissions(studentId, list.rows.map((h) => h.id)),
      getNames({ subjectIds: list.rows.map((h) => h.subject_id), staffIds: list.rows.map((h) => h.created_by) }),
      listFilesMany(list.rows.map((h) => h.id), studentId),
      getFilePolicy(),
    ]);

    const items: HomeworkItem[] = list.rows.map((h) => {
      const s = subs.get(h.id) ?? null;
      return {
        id: h.id,
        subject: names.subject.get(h.subject_id) ?? "Subject",
        title: h.title,
        instructions: h.instructions,
        dueDate: h.due_date,
        teacher: names.staffName.get(h.created_by) ?? null,
        teacherId: h.created_by,
        linkUrl: h.link_url,
        maxMarks: h.max_marks,
        overdue: !s && h.due_date < today,
        teacherFiles: (fileMap.get(h.id) ?? []).filter((f) => f.student_id === null).map(shown),
        myFiles: (fileMap.get(h.id) ?? []).filter((f) => f.student_id === studentId).map(shown),
        submission: s && {
          note: s.note, link_url: s.link_url, submitted_at: s.submitted_at, is_late: s.is_late,
          marks: s.marks, remark: s.remark, checked_at: s.checked_at,
        },
      };
    });
    return <StudentHomework key={studentId} {...view} noClass={false} items={items} policy={policy} />;
  }

  // ---- Staff ----
  if (!session.staffId) return (<div><PageHead title={TITLE} /><Empty icon="classes" title="Nothing to show yet" /></div>);
  const scope = await getStaffScope();
  const yearId = scope.currentYearId ?? year?.id ?? null;
  const isAdmin = scope.isAdmin; // principal / office: read only
  if (!yearId || !scope.sections.length) {
    return <div><PageHead title={TITLE} /><Empty art="no-students" icon="classes" title={session.school.higherEd ? "No class sections to show" : "No classes to show"} line={isAdmin ? (session.school.higherEd ? "No programmes or sections set up this year." : "No classes or sections set up this year.") : "You don't have a class yet. Ask your office to add one."} /></div>;
  }

  const sectionLabel = new Map(scope.sectionMeta.map((m) => [m.id, m.label]));
  const metaById = new Map(scope.sectionMeta.map((m) => [m.id, m]));
  const mayCheck = (h: HomeworkRow) => {
    if (isAdmin) return false;
    const m = metaById.get(h.section_id);
    return !!m && (m.isClassTeacher || m.subjects.some((s) => s.id === h.subject_id));
  };

  // Filters, kept in the address.
  const classId = isAdmin ? (scope.classes.find((c) => c.id === numParam(sp.class))?.id ?? null) : null;
  const sectionPool = classId ? scope.sectionMeta.filter((m) => m.classId === classId) : scope.sectionMeta;
  const sectionId = sectionPool.find((m) => m.id === numParam(sp.section))?.id ?? null;
  const subjectPool = isAdmin
    ? (classId ? (scope.subjectsByClass[classId] ?? scope.subjects) : scope.subjects)
    : (sectionId ? (metaById.get(sectionId)?.subjects ?? []) : scope.subjects);
  const subjectId = subjectPool.find((s) => s.id === numParam(sp.subject))?.id ?? null;

  const filterQs = new URLSearchParams();
  if (classId) filterQs.set("class", String(classId));
  if (sectionId) filterQs.set("section", String(sectionId));
  if (subjectId) filterQs.set("subject", String(subjectId));
  const listHref = filterQs.toString() ? `${BASE}?${filterQs.toString()}` : BASE;
  const openHref = (id: number) => { const q = new URLSearchParams(filterQs); q.set("open", String(id)); return `${BASE}?${q.toString()}`; };

  // ---- One homework: the section's roll with each student's status ----
  const openId = numParam(sp.open);
  if (openId) {
    const hw = await getHomework(openId);
    if (!hw) {
      return <div><PageHead title={TITLE} back={{ href: listHref, label: TITLE }} /><Empty art="no-homework" icon="search" title="Homework not found" line="It may have been deleted, or it's for another class." /></div>;
    }
    const [roster, subs, names, files, policy] = await Promise.all([
      getSectionStudents(hw.section_id, hw.academic_year_id),
      getHomeworkSubmissions(hw.id),
      getNames({ subjectIds: [hw.subject_id], staffIds: [hw.created_by], sectionIds: [hw.section_id] }),
      listHomeworkFiles(hw.id),
      getFilePolicy(),
    ]);
    const teacherFiles = files.filter((f) => f.student_id === null).map(shown);
    const subByStudent = new Map(subs.map((s) => [s.student_id, s]));
    const entries: RosterEntry[] = roster.map((r) => {
      const s = subByStudent.get(r.id) ?? null;
      return {
        studentId: r.id, name: r.name, photo: r.photo, gender: r.gender, roll: r.roll,
        files: files.filter((f) => f.student_id === r.id).map(shown),
        submission: s && {
          id: s.id, note: s.note, link_url: s.link_url, submitted_at: s.submitted_at, is_late: s.is_late,
          marks: s.marks, remark: s.remark, checked_at: s.checked_at,
        },
      };
    });
    const submitted = entries.filter((e) => e.submission).length;
    const checkedCount = entries.filter((e) => e.submission?.checked_at).length;
    const canCheck = mayCheck(hw);
    const isMine = !isAdmin && hw.created_by === session.staffId;
    const marksForm = canCheck && hw.max_marks !== null && hw.due_date < today && entries.length > 0
      ? ((await (await untyped()).rpc("homework_marks_form", { p_homework: hw.id })).data as MarksForm | null) : null;
    const late = entries.filter((e) => e.submission?.is_late).length, waiting = submitted - checkedCount, passed = hw.due_date < today;
    return (
      <div>
        <PageHead title={hw.title} back={{ href: listHref, label: TITLE }}>
          {(hw.instructions || hw.link_url || teacherFiles.length > 0 || isMine) && (
            <PanelButton kind="secondary" label="What was asked" title={hw.title}>
              <div className="space-y-6">
                <Facts facts={[["Set by", <StaffName key="s" id={hw.created_by} name={names.staffName.get(hw.created_by) ?? "Teacher"} />], ["Maximum marks", hw.max_marks !== null ? fmtMarks(hw.max_marks) : "Not marked"],
                  ["Worksheet", hw.link_url?.startsWith("https://") ? <a key="w" href={hw.link_url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Open worksheet</a> : null]]} />
                {hw.instructions && <p className="whitespace-pre-line break-words">{hw.instructions}</p>}
                <FileList files={teacherFiles} empty={isMine ? "No files attached" : undefined} />
                {isMine && policy && <FileUploader homeworkId={hw.id} studentId={null} policy={policy} count={teacherFiles.length} />}
              </div>
            </PanelButton>
          )}
          {isMine && <HomeworkOwnerActions hw={hw} afterDeleteHref={listHref} />}
          {marksForm && <PanelButton kind={marksForm.sent_at ? "secondary" : "primary"} label={marksForm.sent_at ? "Send marks again" : "Send to marks"} title="Send to the marks register">
            <SendHomeworkMarks id={hw.id} title={hw.title} form={marksForm} higherEd={session.school.higherEd} terms={session.school.higherEd ? await termsPerYear() : 2} notHandedIn={entries.filter((e) => !e.submission).length} />
          </PanelButton>}
        </PageHead>
        <FactBlocks facts={[["Section", names.section.get(hw.section_id) ?? sectionLabel.get(hw.section_id)], [session.school.higherEd ? "Course" : "Subject", names.subject.get(hw.subject_id)], [passed ? "Was due" : "Due", fmtDay(hw.due_date)]]} />
        {entries.length > 0 && <Figures items={[
          { title: "Handed in", value: submitted, word: `/${entries.length}`, graph: <Bar pct={(submitted / entries.length) * 100} label={`${submitted} of ${entries.length} handed in`} /> },
          { title: "Not handed in", value: entries.length - submitted, bad: passed && entries.length > submitted },
          { title: "To be checked", value: waiting, bad: canCheck && waiting > 0 }, { title: "Late", value: late },
        ]} />}
        {entries.length ? <SubmissionRoster key={hw.id} entries={entries} maxMarks={hw.max_marks} canCheck={canCheck} /> : <Empty art="no-students" icon="students" title="No students in this section" />}
      </div>
    );
  }

  // ---- The list ----
  const sectionIds = sectionId
    ? [sectionId]
    : classId
      ? sectionPool.map((m) => m.id)
      : isAdmin ? undefined : scope.sectionMeta.map((m) => m.id);
  const list = await listHomework({ yearId, sectionIds, subjectId });
  if (list.missing) return notSetUp;
  const rows = list.rows;
  const [counts, sizes, names] = await Promise.all([
    getSubmissionCounts(rows.map((h) => h.id)),
    getSectionSizes(yearId),
    getNames({ subjectIds: rows.map((h) => h.subject_id), staffIds: rows.map((h) => h.created_by) }),
  ]);

  const policy = isAdmin ? null : await getFilePolicy();
  const formSections: FormSection[] = isAdmin ? [] : scope.sectionMeta.filter((m) => m.subjects.length > 0)
    // a class teacher may set for every subject of the class; what they teach there themselves comes first
    .map((m) => ({ id: m.id, label: m.label, subjects: [...m.subjects].sort((a, b) => Number(!!m.own?.includes(b.id)) - Number(!!m.own?.includes(a.id))).map((s) => ({ id: s.id, name: s.name })) }));
  const word = session.school.higherEd ? "assignment" : "homework";
  const all = rows.map((h) => ({ h, c: counts.get(h.id) ?? { submitted: 0, checked: 0 }, total: sizes.get(h.section_id) ?? 0 }));
  const sent = all.reduce((n, x) => n + x.c.submitted, 0), asked = all.reduce((n, x) => n + x.total, 0), toCheck = all.reduce((n, x) => n + x.c.submitted - x.c.checked, 0);
  return (
    <div>
      <PageHead title={TITLE}>
        {formSections.length > 0 && <PanelButton icon="new" label={`Set ${word}`} startOpen={sp.add === "1"}>
          <HomeworkForm key={`${sectionId ?? 0}-${subjectId ?? 0}`} sections={formSections} defaultSectionId={sectionId} defaultSubjectId={subjectId} today={today} policy={policy} />
        </PanelButton>}
      </PageHead>
      {rows.length > 0 && <div className="max-lg:hidden"><Figures items={[
        { title: "Set", value: num(rows.length) }, { title: "Still open", value: num(rows.filter((h) => h.due_date >= today).length) },
        asked > 0 && { title: "Handed in", value: num(sent), word: `/${num(asked)}`, graph: <Bar pct={(sent / asked) * 100} label={`${sent} of ${asked} handed in`} /> },
        { title: "To be checked", value: num(toCheck), bad: !isAdmin && toCheck > 0 },
      ]} /></div>}
      <HomeworkFilters higherEd={!!session.school.higherEd} classes={isAdmin ? scope.classes.map((c) => ({ id: c.id, label: c.name })) : undefined}
        sections={sectionPool.map((m) => ({ id: m.id, label: m.label }))} subjects={subjectPool.map((s) => ({ id: s.id, label: s.name }))} classId={classId} sectionId={sectionId} subjectId={subjectId} />
      <Records art="no-homework" label={TITLE} none={session.school.higherEd ? "No assignments yet" : "No homework yet"}
        columns={[{ label: "Title", width: "26%" }, { label: "Section", width: "12%" }, { label: session.school.higherEd ? "Course" : "Subject" }, { label: "Due", width: "13%" }, { label: "Handed in", width: "13%" }, { label: "Checked", width: "10%", align: "right" }, ...(isAdmin ? [{ label: "Set by", width: "15%", wide: true }] : [])]}
        rows={all.map(({ h, c, total }): RecordRow => ({ id: h.id, name: h.title, href: openHref(h.id),
          phone: { title: [names.subject.get(h.subject_id), sectionLabel.get(h.section_id)].filter(Boolean).join(", "), line: h.title, act: !isAdmin && c.submitted > c.checked ? "Check" : "Open", pic: <SubjectMark name={names.subject.get(h.subject_id) ?? h.title} />, chips: [{ text: `Due ${fmtDay(h.due_date).split(" ").slice(0, 2).join(" ")}` }] },
          cells: [h.title, sectionLabel.get(h.section_id) ?? "", names.subject.get(h.subject_id) ?? "", fmtDay(h.due_date), total ? `${c.submitted}/${total}` : c.submitted, c.checked, ...(isAdmin ? [<StaffName key="s" id={h.created_by} name={names.staffName.get(h.created_by) ?? ""} />] : [])] }))} />
    </div>
  );
}
