// A certification course certificate as a PDF document, drawn in the browser (no file is stored).
import type { PdfDoc } from "@/lib/pdf";
import { MODE, dmy, hrs, type CcCertData } from "./types";

export function certPdf(c: CcCertData, verifyUrl: string): PdfDoc {
  const when = c.starts_on && c.ends_on ? `${dmy(c.starts_on)} to ${dmy(c.ends_on)}` : c.ends_on ? `ended ${dmy(c.ends_on)}` : "";
  return {
    filename: `Certificate ${c.number.replace(/\//g, "-")} ${c.student}`,
    title: "Certificate of completion",
    meta: [c.number, `Issued ${dmy(c.issued_on)}`],
    school: c.school,
    orientation: "landscape",
    blocks: [
      { kind: "text", lines: [`This is to certify that ${c.student} (admission no. ${c.admission_no}) ${c.cert_text?.trim() || "has successfully completed the certification course"}`, c.course] },
      { kind: "facts", items: [["Course", c.course], ["Department", c.department ?? "-"], ["Duration", hrs(c.hours)], ["Mode", MODE[c.mode] ?? c.mode], ...(when ? [["Held", when] as [string, string]] : []),
        ...(c.attendance_pct != null ? [["Attendance", `${Number(c.attendance_pct)}%`] as [string, string]] : []),
        ...(c.marks != null && c.max_marks != null ? [["Marks", `${Number(c.marks)} out of ${Number(c.max_marks)}`] as [string, string]] : []),
        ...(c.credits != null ? [["Credits", String(Number(c.credits))] as [string, string]] : [])] },
      { kind: "signatures", labels: [c.coordinator ? `Course coordinator, ${c.coordinator}` : "Course coordinator", "Principal"] },
      { kind: "qr", data: verifyUrl, lines: ["Scan to check this certificate.", verifyUrl.replace(/^https:\/\//, "")] },
    ],
  };
}
