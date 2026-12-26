// The final degree or diploma, one landscape page each: name, title, class, number and a code anyone can scan (1082).
import { logDownload } from "@/lib/access-log-client";
import { openPdf, pdfClean, photoData, safeFile } from "@/lib/pdf";
import type { DegreeCert } from "@/app/dashboard/graduation/actions";

const INK: [number, number, number] = [17, 24, 39], SOFT: [number, number, number] = [75, 85, 99], GOLD: [number, number, number] = [158, 124, 52];
const longDay = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); };
const WORDS = { degree: "has been awarded the degree of", diploma: "has been awarded the", certificate: "has been awarded the" };

export async function downloadDegrees(list: DegreeCert[], o: { school: string; logo: string | null; signers: { title: string; name: string | null }[]; verifyBase: string; filename: string; /** the copy number of a duplicate */ duplicate?: number }) {
  if (!list.length) return;
  const [{ doc, qr }, logo] = await Promise.all([openPdf("landscape"), photoData(o.logo)]);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), mid = W / 2;
  /* one centred line, made smaller until it fits */
  const line = (text: string, y: number, size: number, style: "normal" | "bold" | "italic" = "normal", colour = INK, max = W - 60) => {
    const t = pdfClean(text).trim();
    doc.setFont("times", style); doc.setFontSize(size); doc.setTextColor(...colour);
    while (doc.getTextWidth(t) > max && size > 10) doc.setFontSize(--size);
    doc.text(t, mid, y, { align: "center" });
  };
  list.forEach((c, i) => {
    if (i) doc.addPage();
    const s = c.snapshot;
    doc.setDrawColor(...GOLD); doc.setLineWidth(1.2); doc.rect(8, 8, W - 16, H - 16); doc.setLineWidth(0.3); doc.rect(11, 11, W - 22, H - 22);
    if (logo) {
      try { const p = doc.getImageProperties(logo), h = 20, w = Math.min(50, (p.width / p.height) * h); doc.addImage(logo, p.fileType, mid - w / 2, 17, w, h); } catch { /* prints without the logo */ }
    }
    doc.setFont("times", "normal"); doc.setFontSize(10.5); doc.setTextColor(...SOFT);
    doc.text(`No. ${pdfClean(c.number)}`, W - 18, 21, { align: "right" });
    if (o.duplicate) { doc.setFont("times", "bold"); doc.setTextColor(...INK); doc.text(`DUPLICATE ${o.duplicate}`, 18, 21); }
    line(o.school, 50, 27, "bold");
    line("This is to certify that", 66, 14, "italic", SOFT);
    line(s.name, 80, 25, "bold");
    const no = s.reg_no || s.admission_no;
    if (no) line(`Registration number ${no}`, 88, 11.5, "normal", SOFT);
    line(`having fulfilled all the requirements, ${WORDS[c.kind]}`, 101, 14, "italic", SOFT);
    line(s.title, 115, 23, "bold");
    const more = [s.division, s.medal].filter(Boolean).join(", ");
    if (more) line(more, 125, 14, "normal");
    line(`at the convocation held on ${longDay(s.held_on)}`, 137, 14, "italic", SOFT);
    const url = o.verifyBase + c.verify_token, code = qr(0, "M"); code.addData(url); code.make();
    const n = code.getModuleCount(), size = 24, cell = size / n, x0 = mid - size / 2, y0 = 153;
    doc.setFillColor(...INK);
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (code.isDark(r, k)) doc.rect(x0 + k * cell, y0 + r * cell, cell, cell, "F");
    doc.setFont("times", "normal"); doc.setFontSize(8.5); doc.setTextColor(...SOFT); doc.text("Scan to check this certificate", mid, y0 + size + 4.5, { align: "center" });
    o.signers.slice(0, 2).forEach((g, k) => {
      const x = k === 0 ? 28 : W - 28 - 68;
      doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(x, 174, x + 68, 174);
      doc.setFont("times", "normal"); doc.setTextColor(...INK); doc.setFontSize(11.5); doc.text(pdfClean(g.title), x + 34, 180, { align: "center" });
      if (g.name) { doc.setFontSize(10); doc.setTextColor(...SOFT); doc.text(pdfClean(g.name), x + 34, 185.5, { align: "center" }); }
    });
  });
  const name = safeFile(o.filename);
  doc.save(`${name}.pdf`);
  logDownload("PDF", name, { documents: list.length });
}
