// The no dues certificate: one page with the number, the student, the departments that cleared and a code anyone can scan (1110).
import { logDownload } from "@/lib/access-log-client";
import { openPdf, pdfClean, photoData, safeFile } from "@/lib/pdf";
import { noDuesPrint, type NoDuesCert } from "@/app/dashboard/certificates/no-dues-actions";

const INK: [number, number, number] = [17, 24, 39], SOFT: [number, number, number] = [75, 85, 99];
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const FOR: Record<string, string> = { leaving: "leaving the institution", transfer: "transfer to another institution", certificate: "the issue of a certificate" };

/** Gives the words for what went wrong, or nothing. */
export async function downloadNoDues(c: NoDuesCert): Promise<string | void> {
  const o = await noDuesPrint();
  if (!o) return "Sign in again to download it.";
  const [{ doc, qr }, logo] = await Promise.all([openPdf("portrait"), photoData(o.logo)]);
  const W = doc.internal.pageSize.getWidth(), mid = W / 2, s = c.snapshot;
  const put = (text: string, y: number, size: number, style: "normal" | "bold" = "normal", colour = INK) => {
    doc.setFont("times", style); doc.setFontSize(size); doc.setTextColor(...colour);
    const lines = doc.splitTextToSize(pdfClean(text).trim(), W - 50) as string[];
    doc.text(lines, mid, y, { align: "center", lineHeightFactor: 1.4 });
    return y + lines.length * size * 0.494;
  };
  if (logo) { try { const p = doc.getImageProperties(logo), h = 20, w = Math.min(50, (p.width / p.height) * h); doc.addImage(logo, p.fileType, mid - w / 2, 18, w, h); } catch { /* prints without the logo */ } }
  let y = put(o.school, 50, 19, "bold");
  y = put("No dues certificate", y + 6, 15, "bold");
  doc.setFont("times", "normal"); doc.setFontSize(11); doc.setTextColor(...SOFT);
  doc.text(`No. ${c.number}`, 25, y + 8); doc.text(day(c.issued), W - 25, y + 8, { align: "right" });
  const no = s.reg_no || s.admission_no;
  y = put(`This is to certify that ${s.name}${no ? `, registration number ${no}` : ""}${s.programme ? `, ${s.programme},` : ""} has no dues with the departments named below, as on ${day(c.issued)}. It is given for ${FOR[s.purpose] ?? "the student's use"}.`, y + 24, 13);
  y += 10;
  doc.setFontSize(12); doc.setTextColor(...INK);
  s.departments.forEach((d, i) => { const col = i % 2; if (!col && i) y += 8; doc.text(pdfClean(d), col ? mid + 5 : 25, y); });
  y = Math.max(y + 24, 190);
  const url = o.verifyBase + c.token, code = qr(0, "M"); code.addData(url); code.make();
  const n = code.getModuleCount(), size = 28, cell = size / n;
  doc.setFillColor(...INK);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (code.isDark(r, k)) doc.rect(25 + k * cell, y + r * cell, cell, cell, "F");
  doc.setFontSize(9); doc.setTextColor(...SOFT); doc.text("Scan to check this certificate", 25, y + size + 5);
  doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(W - 90, y + 18, W - 25, y + 18);
  doc.setFontSize(11.5); doc.setTextColor(...INK); doc.text(pdfClean(o.signer.title), W - 57.5, y + 24, { align: "center" });
  if (o.signer.name) { doc.setFontSize(10); doc.setTextColor(...SOFT); doc.text(pdfClean(o.signer.name), W - 57.5, y + 29.5, { align: "center" }); }
  const name = safeFile(`No dues ${c.number} ${s.name}`);
  doc.save(`${name}.pdf`);
  logDownload("PDF", name, { documents: 1 });
}
