// Provisional admissions, who stays away for long, and who left this year and why (UDISE+ and AISHE dropouts, management; 0622).
// Read only: a row opens the student, where the office acts.
import { StudentName } from "@/ui/student-name";
import { BarList } from "@/ui/parts";
import { Records, type RecordRow } from "@/components/student/record-list";
import { Body, Row, Section, Tile, num } from "@/components/lead/parts";
import { fmtDay } from "@/components/fees/shared";

export type LeaverRow = { reason: string; to_status: string; class_name: string; students: number };
export type ProvisionalRow = { student_id: number; full_name: string; admission_no: string; provisional_until: string; provisional_note: string | null; overdue: boolean };
export type AbsenteeRow = { student_id: number; full_name: string; admission_no: string; class_section: string | null; absent_days: number; absent_since: string };

const REASON: Record<string, string> = {
  transfer: "Transfer (TC)", campus_transfer: "Campus transfer", migration: "Migration", dropout: "Dropped out", long_absence: "Long absence",
  cancelled: "Admission cancelled", rusticated: "Rusticated", expelled: "Expelled", deceased: "Passed away", graduated: "Graduated",
  passed_out: "Passed out", other: "Other", "not given": "Not given",
};

export function LeavingReports({ leavers, absentees, days, provisional, edition = "school" }: { edition?: "school" | "college" | "university"; leavers: LeaverRow[]; absentees: AbsenteeRow[]; days: number; provisional: ProvisionalRow[] }) {
  const by = new Map<string, number>();
  for (const r of leavers) by.set(r.reason, (by.get(r.reason) ?? 0) + Number(r.students));
  return (
    <>
      {provisional.length > 0 && (
        <Section title="Provisional admissions">
          <Records label="Provisional admissions" size={50} columns={[{ label: "Student", width: "30%" }, { label: "Admission no", width: "18%", wide: true }, { label: "Papers pending" }, { label: "Until", width: "20%" }]}
            rows={provisional.map((p): RecordRow => ({ id: p.student_id, name: p.full_name, href: `/dashboard/students/${p.student_id}`,
              cells: [<StudentName key="n" id={p.student_id} name={p.full_name} />, p.admission_no, p.provisional_note ?? "", p.overdue ? <b key="d" className="text-[var(--k-alert)]">{fmtDay(p.provisional_until)}</b> : fmtDay(p.provisional_until)] }))} />
        </Section>
      )}
      <Section title={`Absent ${days} or more ${edition === "school" ? "school" : "working"} days in a row`}>
        <Records label="Long absences" size={50} none="No one" columns={[{ label: "Student", width: "30%" }, { label: "Class", width: "18%" }, { label: "Absent since" }, { label: "Days", align: "right", width: "20%" }]}
          rows={absentees.map((a): RecordRow => ({ id: a.student_id, name: a.full_name, href: `/dashboard/students/${a.student_id}`, cells: [<StudentName key="n" id={a.student_id} name={a.full_name} />, a.class_section ?? a.admission_no, fmtDay(a.absent_since), num(a.absent_days)] }))} />
      </Section>
      {by.size === 0 ? <Section title="Who left this year"><p>No one has left this year.</p></Section>
        : <Body><Row><Tile title="Who left this year, and why" size="c7"><BarList label="Students who left, by reason" items={[...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: REASON[k] ?? k, value: n }))} /></Tile></Row></Body>}
    </>
  );
}
