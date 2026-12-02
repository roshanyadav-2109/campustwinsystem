// An admit card as a PDF document (one page per student).
import type { PdfDoc } from "@/lib/pdf";

export type AdmitPaper = { date: string; start: string; end: string; subject: string; note: string | null };

const day = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${iso.split("-").reverse().join("/")} (${d.toLocaleDateString("en-IN", { weekday: "short" })})`;
};
const hm = (t: string) => t.slice(0, 5);

export function admitCardPdf(a: { exam: string; school: string; student: string; admissionNo: string; roll: number | null; classLabel: string; instructions: string | null; papers: AdmitPaper[]; verifyUrl: string; photo?: string | null; higherEd?: boolean }): PdfDoc {
  // colleges and universities: hall ticket wording and their own signatories
  const he = !!a.higherEd;
  return {
    filename: `${he ? "Hall ticket" : "Admit card"} ${a.student} ${a.exam}`,
    title: he ? "Hall ticket" : "Admit card",
    meta: [a.exam],
    school: a.school,
    photo: a.photo ?? null,
    blocks: [
      { kind: "facts", items: [["Student", a.student], [he ? "Programme" : "Class", a.classLabel], ["Roll no.", a.roll == null ? "-" : String(a.roll)], [he ? "Enrolment no." : "Admission no.", a.admissionNo]] },
      { kind: "table", heading: "Date sheet", headers: ["Date", "Time", "Subject", "Note"],
        rows: a.papers.map((p) => [day(p.date), `${hm(p.start)} to ${hm(p.end)}`, p.subject, p.note ?? ""]) },
      ...(a.instructions ? [{ kind: "text" as const, heading: "Instructions", lines: a.instructions.split(/\r?\n/).filter(Boolean) }] : []),
      { kind: "signatures", labels: he ? ["Student", "Head of Department", "Controller of Examinations"] : ["Student", "Class teacher", "Principal"] },
      { kind: "qr", data: a.verifyUrl, lines: [he ? "Scan to check this hall ticket." : "Scan to check this admit card.", a.verifyUrl.replace(/^https:\/\//, "")] },
    ],
  };
}
