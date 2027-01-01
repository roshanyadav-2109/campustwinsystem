"use client";
// How a class is doing over the last 30 days (1143): who needs attention first, and why, in words.
import { StudentName } from "@/ui/student-name";
import { usePathname } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import { Empty, Filter, FilterBar, Note } from "@/ui/parts";
import { SmartTable, type SmartCol } from "@/ui/smart-table";
import { Figures } from "@/components/lead/figures";

export type RecentRow = { student_id: number; full_name: string; roll_no: number | null; homework_given: number; homework_done: number; tests_given: number; tests_taken: number;
  test_average: number | null; present: number; marked: number; subject_attendance: boolean };

const pct = (r: RecentRow) => (r.marked ? Math.round((100 * r.present) / r.marked) : null);
/** What is wrong, in words, and how much it counts when sorting. */
function look(r: RecentRow, min: number) {
  const why: string[] = [];
  let weight = 0;
  const missed = r.homework_given - r.homework_done, skipped = r.tests_given - r.tests_taken, att = pct(r), avg = r.test_average;
  if (missed > 0) { why.push(`${missed} homework${missed === 1 ? "" : "s"} not handed in`); weight += missed * 2; }
  if (skipped > 0) { why.push(`${skipped} test${skipped === 1 ? "" : "s"} not taken`); weight += skipped * 2; }
  if (att != null && att < min) { why.push(`Attendance ${att}%`); weight += 2 + (min - att) / 5; }
  if (avg != null && Number(avg) < 40) { why.push(`Test average ${Math.round(Number(avg))}%`); weight += 2 + (40 - Number(avg)) / 5; }
  return { why, weight };
}

export function ProgressRecent({ rows, failed, sections, subjects, sectionId, subjectId, whole, higherEd, minimum }: {
  rows: RecentRow[]; failed: boolean; sections: { id: number; name: string }[]; subjects: { id: number; name: string }[]; sectionId: number; subjectId: number | null;
  /** the class teacher and the heads may see all subjects together */ whole: boolean; higherEd: boolean; /** the attendance the institution asks for */ minimum: number;
}) {
  const navigate = useNavigate(), path = usePathname();
  const go = (section: number, subject: string) => navigate(`${path}?view=recent&section=${section}${subject ? `&subject=${subject}` : ""}`);
  const list = rows.map((r) => ({ ...r, ...look(r, minimum) })).sort((a, b) => b.weight - a.weight || (a.roll_no ?? 0) - (b.roll_no ?? 0));
  type Row = (typeof list)[number];
  const need = list.filter((r) => r.why.length).length;
  const of = (done: number, given: number) => (given ? `${done}/${given}` : "");
  const wide = "max-lg:hidden text-center";
  const cols: SmartCol<Row>[] = [
    { key: "name", label: "Student", head: true, noFilter: true, text: (r) => r.full_name, cell: (r) => <StudentName id={r.student_id} name={r.full_name}>{r.full_name}{r.why.length > 0 && <span className="block text-[13px] lg:hidden">{r.why.join(", ")}</span>}</StudentName> },
    { key: "why", label: "Needs attention", className: "max-lg:hidden", noFilter: true, text: (r) => r.why.join(", "), sortBy: (r) => -r.weight, cell: (r) => r.why.join(", ") },
    { key: "hw", label: "Homework handed in", className: wide, noFilter: true, text: (r) => of(r.homework_done, r.homework_given), sortBy: (r) => r.homework_done - r.homework_given, cell: (r) => of(r.homework_done, r.homework_given) },
    { key: "tests", label: "Tests taken", className: wide, noFilter: true, text: (r) => of(r.tests_taken, r.tests_given), sortBy: (r) => r.tests_taken - r.tests_given, cell: (r) => of(r.tests_taken, r.tests_given) },
    { key: "avg", label: "Test average", className: wide, noFilter: true, text: (r) => (r.test_average == null ? "" : `${Math.round(Number(r.test_average))}%`), sortBy: (r) => Number(r.test_average ?? 101), cell: (r) => (r.test_average == null ? "" : `${Math.round(Number(r.test_average))}%`) },
    { key: "att", label: subjectId && !rows[0]?.subject_attendance ? "Class attendance" : "Attendance", className: wide, noFilter: true, text: (r) => (pct(r) == null ? "" : `${pct(r)}%`), sortBy: (r) => pct(r) ?? 101, cell: (r) => (pct(r) == null ? "" : `${pct(r)}%`) },
  ];
  const all = whole ? [{ value: "", label: "All" }] : [];
  return (
    <>
      {list.length > 0 && <Figures items={[{ title: "Need attention", value: need, word: `/${list.length}`, bad: need > 0 }]} />}
      <FilterBar label="Class and subject">
        <Filter label="Class" value={String(sectionId)} onChange={(v) => go(Number(v), "")} options={sections.map((s) => ({ value: String(s.id), label: s.name }))} />
        <Filter label={higherEd ? "Course" : "Subject"} value={subjectId ? String(subjectId) : ""} onChange={(v) => go(sectionId, v)} options={[...all, ...subjects.map((s) => ({ value: String(s.id), label: s.name }))]} />
      </FilterBar>
      {failed ? <Note ok={false}>Couldn&apos;t load that. Refresh the page.</Note> : !list.length ? <Empty art="no-students" title="No students to show" /> : (
        <>
          <p className="mb-3">Homework counts when someone in the class handed it in online.</p>
          <SmartTable id="progress-recent" rows={list} cols={cols} rowKey={(r) => r.student_id} onOpen={(r) => navigate(`${path}?studentId=${r.student_id}&section=${sectionId}`)} />
        </>
      )}
    </>
  );
}
