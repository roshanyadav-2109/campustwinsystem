// The tabulation register: every student of a section against every course of the semester, internal, end-semester, total and grade,
// with SGPA, CGPA and result. Printed for the examination committee to sign, or as a spreadsheet.
import { downloadPdf, type PdfCell } from "@/lib/pdf";
import { downloadXlsx } from "@/lib/xlsx";
import type { PreviewRow } from "@/components/lead/results-desk";

type Published = { sgpa: number | null; cgpa: number | null; withheld_reason: string | null };
export type TabStudent = { id: number; name: string; roll: number | null; number: string; list: PreviewRow[]; sgpa: number | null; pub: Published | undefined };
const n = (v: number | null) => (v == null ? "-" : String(Math.round(Number(v) * 100) / 100));
const fixed = (v: number | null | undefined) => (v == null ? "" : Number(v).toFixed(2));
const COLS = 7; // at most this many courses across one landscape page

function outcome(s: TabStudent) {
  if (s.pub?.withheld_reason) return "Held back";
  if (s.list.some((r) => r.status === "incomplete" || r.status === "no_scheme")) return "Marks missing";
  if (s.list.some((r) => r.status === "no_cut")) return "Grade cut-offs not fixed";
  const f = s.list.filter((r) => r.status === "fail" || r.status === "absent");
  return f.length ? `Fail (${f.length})` : "Pass";
}
const total = (r: PreviewRow) => (r.cia == null && r.ese == null ? null : Number(r.cia ?? 0) + Number(r.ese ?? 0));
const word = (r: PreviewRow) => (r.status === "absent" ? "Ab" : r.status === "withdrawn" ? "W" : r.status === "incomplete" || r.status === "no_scheme" || r.status === "no_cut" ? "" : r.grade ?? "");

export function coursesOf(students: TabStudent[]) {
  const m = new Map<number, PreviewRow>();
  for (const s of students) for (const r of s.list) if (!m.has(r.course_id)) m.set(r.course_id, r);
  return [...m.values()].sort((a, b) => a.course_code.localeCompare(b.course_code));
}

export async function tabulationPdf(o: { students: TabStudent[]; semester: string; section: string; draft: boolean; signers: string[] }) {
  const courses = coursesOf(o.students), parts: PreviewRow[][] = [];
  const size = Math.ceil(courses.length / Math.ceil(courses.length / COLS || 1)) || 1;
  for (let i = 0; i < courses.length; i += size) parts.push(courses.slice(i, i + size));
  const pass = o.students.filter((s) => outcome(s) === "Pass").length, fail = o.students.filter((s) => outcome(s).startsWith("Fail")).length;
  await downloadPdf({
    filename: `Tabulation register ${o.section} ${o.semester}`, title: "Tabulation register", meta: [`${o.section}, ${o.semester}`, o.draft ? "Draft: not every result is published" : ""], orientation: "landscape",
    blocks: [
      ...parts.map((cs, i) => ({ kind: "table" as const, heading: parts.length > 1 ? `Courses ${i * size + 1} to ${i * size + cs.length}` : undefined, compact: true,
        headers: ["Roll", "Number", "Student", ...cs.map((c) => `${c.course_code}\n(${n(c.credits)} cr)`), ...(i === parts.length - 1 ? ["SGPA", "CGPA", "Result"] : [])],
        rows: o.students.map((s): PdfCell[] => [s.roll, s.number, s.name, ...cs.map((c): PdfCell => {
          const r = s.list.find((x) => x.course_id === c.course_id);
          if (!r) return "";
          if (r.grade?.startsWith("Audit")) return r.grade;
          const t = total(r);
          return `${n(r.cia)} + ${r.status === "absent" ? "Ab" : n(r.ese)}${t == null || (r.ese == null && r.status !== "absent") ? "" : ` = ${n(t)}`}\n${word(r)}`;
        }), ...(i === parts.length - 1 ? [fixed(s.pub?.sgpa ?? s.sgpa), fixed(s.pub?.cgpa), outcome(s)] : [])]) })),
      { kind: "table", heading: "Courses", headers: ["Code", "Course", "Credits", "Internal out of", "End-semester out of"], right: [2, 3, 4], compact: true,
        rows: courses.map((c) => { const all = o.students.flatMap((s) => s.list.filter((r) => r.course_id === c.course_id)); return [c.course_code, c.course_name, n(c.credits), n(all.find((r) => r.cia_max != null)?.cia_max ?? null), n(all.find((r) => r.ese_max != null)?.ese_max ?? null)]; }) },
      { kind: "facts", heading: "Summary", items: [["Students", String(o.students.length)], ["Passed", String(pass)], ["Failed", String(fail)], ["Held back or marks missing", String(o.students.length - pass - fail)]] },
      { kind: "signatures", labels: ["Tabulator", "Checked by", ...o.signers] },
    ],
  });
}

export function tabulationSheet(o: { students: TabStudent[]; semester: string; section: string }) {
  const courses = coursesOf(o.students);
  downloadXlsx(`Tabulation register ${o.section} ${o.semester}`, ["Roll", "Number", "Student", ...courses.flatMap((c) => [`${c.course_code} internal`, `${c.course_code} end-semester`, `${c.course_code} total`, `${c.course_code} grade`]), "SGPA", "CGPA", "Result"],
    o.students.map((s) => [s.roll, s.number, s.name, ...courses.flatMap((c) => { const r = s.list.find((x) => x.course_id === c.course_id); return r ? [r.cia, r.status === "absent" ? "Ab" : r.ese, total(r), word(r)] : [null, null, null, null]; }),
      s.pub?.sgpa ?? (s.sgpa == null ? null : Math.round(s.sgpa * 100) / 100), s.pub?.cgpa ?? null, outcome(s)]), "Tabulation");
}
