// Client-side PDF writer for the Reports screen (jsPDF + jspdf-autotable).
// The page (server) describes the document as plain data — a `PdfDoc` — and a
// button in the browser turns it into a real .pdf download. jsPDF is loaded
// only when someone clicks, so it never weighs down the page itself.
import { logDownload } from "@/lib/access-log-client";

import { SCHOOL } from "@/lib/school";

// The current tenant's full name for PDF letterheads/footers, set once by the
// app shell (so every download uses the right institution, not the build-time
// default). A PdfDoc may still override it via `school`.
let _pdfSchool: string | null = null;
export function setPdfSchool(name: string) { _pdfSchool = name?.trim() || null; }
function pdfSchoolName() { return _pdfSchool || SCHOOL.fullName; }

/** A table cell. `low: true` draws the small red triangle used for low attendance. */
export type PdfCell = string | number | null | undefined | { text: string; low?: boolean };

export type PdfBlock =
  /** Label / value pairs shown as two columns (student details, totals). */
  | { kind: "facts"; heading?: string; items: [string, string][] }
  /** A plain table. `right` lists the column indexes to right-align (numbers). */
  | { kind: "table"; heading?: string; headers: string[]; rows: PdfCell[][]; right?: number[]; widths?: Record<number, number>; compact?: boolean }
  /** One table split into groups, each with a shaded heading row (class / section). */
  | { kind: "grouped"; heading?: string; headers: string[]; groups: { label: string; rows: PdfCell[][] }[]; right?: number[]; widths?: Record<number, number> }
  /** Short lines of text (e.g. notices sent). */
  | { kind: "text"; heading?: string; lines: string[] }
  /** A QR code (drawn as squares, sharp at any size) with short lines beside it. */
  | { kind: "qr"; heading?: string; data: string; lines: string[] }
  /** Lines to sign on, side by side, each with its label under it. */
  | { kind: "signatures"; heading?: string; labels: string[] }
  /** A large marking across the top, e.g. "DUPLICATE". */
  | { kind: "banner"; heading?: string; text: string };

export type PdfDoc = {
  filename: string;
  title: string;
  /** Lines under the title: period, section, year… */
  meta: string[];
  orientation?: "portrait" | "landscape";
  blocks: PdfBlock[];
  /** Override the letterhead institution name (defaults to the current tenant). */
  school?: string;
  /** The student's photo (a web address), printed at the top right of the first page. */
  photo?: string | null;
};

const INK: [number, number, number] = [17, 24, 39];
const MUTED: [number, number, number] = [75, 85, 99];
const LINE: [number, number, number] = [209, 213, 219];
const HEAD_FILL: [number, number, number] = [235, 243, 252];
const HEAD_TEXT: [number, number, number] = [15, 108, 189];
const GROUP_FILL: [number, number, number] = [245, 249, 254];
const RED: [number, number, number] = [196, 49, 75];

// The built-in PDF fonts cover Western characters only; swap the few
// typographic ones we use and drop anything else so nothing prints as junk.
export const pdfClean = (s: string) => clean(s);
const clean = (s: string) =>
  s.replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/[★☆]/g, "").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");

const cellText = (c: PdfCell): string =>
  c == null || c === "" ? "-" : typeof c === "object" ? clean(c.text) : clean(String(c));

export const safeFile = (s: string) => clean(s).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim() || "report";

export type QrFactory = (typeNumber: 0, level: "L" | "M" | "Q" | "H") => { addData: (d: string) => void; make: () => void; getModuleCount: () => number; isDark: (r: number, c: number) => boolean };
type Lib = { doc: import("jspdf").jsPDF; autoTable: typeof import("jspdf-autotable").default; qr: QrFactory };

export async function openPdf(orientation: PdfDoc["orientation"]): Promise<Lib> {
  const [{ jsPDF }, { default: autoTable }, qrMod] = await Promise.all([import("jspdf"), import("jspdf-autotable"), import("qrcode-generator")]);
  const qr = ((qrMod as unknown as { default?: QrFactory }).default ?? (qrMod as unknown as QrFactory));
  return { doc: new jsPDF({ orientation: orientation ?? "portrait", unit: "mm", format: "a4", compress: true }), autoTable, qr };
}

// Photos are fetched once, in the browser, and embedded; a photo that cannot load leaves an empty box.
export async function photoData(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => resolve(null); r.readAsDataURL(blob); });
  } catch { return null; }
}

export async function downloadPdf(spec: PdfDoc) {
  const lib = await openPdf(spec.orientation);
  drawDoc(lib, spec, 1, await photoData(spec.photo));
  const name = safeFile(spec.filename);
  lib.doc.save(name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`);
  logDownload("PDF", name);
}

// Several documents in one file — e.g. every pupil's report card for a class.
// Each starts on a fresh page with its own letterhead and its own "Page x of y".
export async function downloadPdfBook(specs: PdfDoc[], filename: string) {
  if (!specs.length) return;
  const lib = await openPdf(specs[0].orientation);
  // six at a time, so a whole class does not open hundreds of downloads at once
  const photos: (string | null)[] = [];
  for (let i = 0; i < specs.length; i += 6) photos.push(...await Promise.all(specs.slice(i, i + 6).map((s) => photoData(s.photo))));
  specs.forEach((spec, i) => {
    if (i > 0) lib.doc.addPage();
    drawDoc(lib, spec, lib.doc.getNumberOfPages(), photos[i]);
  });
  const name = safeFile(filename);
  lib.doc.save(name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`);
  logDownload("PDF", name, { documents: specs.length });
}

// Draws one document starting on page `first` (already the current page).
function drawDoc({ doc, autoTable, qr }: Lib, spec: PdfDoc, first: number, photo: string | null = null) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 14;
  const title = clean(spec.title);
  const schoolName = clean(spec.school || pdfSchoolName());

  // ---- First-page letterhead ----
  let y = M + 2;
  // the student's photo, top right (passport size, 25 x 30 mm)
  if (spec.photo !== undefined) {
    const pw = 25, ph = 30, px = pageW - M - pw, py = M - 4;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.rect(px, py, pw, ph);
    if (photo) { try { doc.addImage(photo, photo.startsWith("data:image/png") ? "PNG" : "JPEG", px, py, pw, ph); } catch { /* keep the box */ } }
    else { doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text("Photo", px + pw / 2, py + ph / 2, { align: "center" }); }
  }
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold"); doc.setFontSize(15);
  doc.text(schoolName, M, y);
  y += 7;
  doc.setFontSize(12);
  doc.text(title, M, y);
  y += 5.5;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
  for (const line of spec.meta.filter(Boolean)) { doc.text(clean(line), M, y); y += 4.5; }
  if (spec.photo !== undefined) y = Math.max(y, M + 28);
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3);
  doc.line(M, y, pageW - M, y);
  y += 5;

  // Room for the running header on pages 2+ and the footer on every page.
  const margin = { top: M + 8, bottom: M + 4, left: M, right: M };
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;

  const heading = (text: string | undefined) => {
    if (!text) return;
    if (y > pageH - margin.bottom - 20) { doc.addPage(); y = margin.top; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...INK);
    doc.text(clean(text), M, y);
    y += 3;
  };

  const baseTable = {
    margin,
    theme: "grid" as const,
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.8 },
    headStyles: { fillColor: HEAD_FILL, textColor: HEAD_TEXT, fontStyle: "bold" as const },
  };

  for (const b of spec.blocks) {
    heading(b.heading);
    let drawnTo: number | null = null;
    if (b.kind === "qr") {
      const size = 26;
      if (y + size > pageH - margin.bottom) { doc.addPage(); y = margin.top; }
      const code = qr(0, "M"); code.addData(b.data); code.make();
      const n = code.getModuleCount(), cell = size / n;
      doc.setFillColor(...INK);
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (code.isDark(r, c)) doc.rect(M + c * cell, y + r * cell, cell, cell, "F");
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      b.lines.forEach((l, i) => doc.text(clean(l), M + size + 5, y + 5 + i * 4.5));
      drawnTo = y + size;
    } else if (b.kind === "signatures") {
      if (y + 24 > pageH - margin.bottom) { doc.addPage(); y = margin.top; }
      const n = Math.max(1, b.labels.length), gap = 8, w = (pageW - 2 * M - gap * (n - 1)) / n, ly = y + 16;
      doc.setDrawColor(...INK); doc.setLineWidth(0.3);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      b.labels.forEach((l, i) => { const x = M + i * (w + gap); doc.line(x, ly, x + w, ly); doc.text(clean(l), x, ly + 4.5); });
      drawnTo = ly + 6;
    } else if (b.kind === "banner") {
      doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(...RED);
      doc.text(clean(b.text), pageW / 2, y + 4, { align: "center" });
      drawnTo = y + 6;
    } else if (b.kind === "facts") {
      autoTable(doc, {
        ...baseTable, startY: y, theme: "plain",
        body: b.items.map(([k, v]) => [clean(k), clean(v || "-")]),
        columnStyles: { 0: { fontStyle: "bold", cellWidth: 45, textColor: MUTED } },
      });
    } else if (b.kind === "text") {
      autoTable(doc, { ...baseTable, startY: y, theme: "plain", body: (b.lines.length ? b.lines : ["-"]).map((l) => [clean(l)]) });
    } else {
      const right = new Set(b.right ?? []);
      const columnStyles: Record<number, { halign?: "right"; cellWidth?: number }> = {};
      for (const i of right) columnStyles[i] = { halign: "right" };
      for (const [i, w] of Object.entries(b.widths ?? {})) columnStyles[Number(i)] = { ...columnStyles[Number(i)], cellWidth: w };
      // Long lists (whole school) use a tighter row so more pupils fit on a page.
      const compact = b.kind === "grouped" || (b.kind === "table" && !!b.compact);
      // A table whose headings are all empty is drawn without a heading row.
      const noHead = b.headers.every((h) => !h);
      // Remember which body cells get the low-attendance triangle.
      const low = new Set<string>();
      type BodyRow = (string | { content: string; colSpan: number; styles: Record<string, unknown> })[];
      const body: BodyRow[] = [];
      const pushRows = (rows: PdfCell[][]) => {
        for (const r of rows) {
          r.forEach((c, ci) => { if (c && typeof c === "object" && c.low) low.add(`${body.length}:${ci}`); });
          body.push(r.map(cellText));
        }
      };
      if (b.kind === "table") pushRows(b.rows);
      else for (const g of b.groups) {
        body.push([{ content: clean(g.label), colSpan: b.headers.length, styles: { fillColor: GROUP_FILL, fontStyle: "bold", textColor: INK } }]);
        pushRows(g.rows);
      }
      autoTable(doc, {
        ...baseTable, startY: y,
        styles: compact ? { ...baseTable.styles, fontSize: 8.5, cellPadding: 1.1 } : baseTable.styles,
        head: noHead ? undefined : [b.headers.map(clean)],
        body,
        columnStyles,
        showHead: noHead ? "never" : "everyPage",
        didParseCell: (d) => { if (d.section === "head" && right.has(d.column.index)) d.cell.styles.halign = "right"; },
        didDrawCell: (d) => {
          if (d.section !== "body" || !low.has(`${d.row.index}:${d.column.index}`)) return;
          // Small red "down" triangle at the left of the cell, like on screen.
          const s = 2.2, cx = d.cell.x + 2.6, cy = d.cell.y + d.cell.height / 2;
          doc.setFillColor(...RED);
          doc.triangle(cx - s / 2, cy - s / 2.4, cx + s / 2, cy - s / 2.4, cx, cy + s / 2, "F");
        },
      });
    }
    y = (drawnTo ?? lastY()) + 7;
  }

  // ---- Running header (its pages 2+) and footer with page numbers ----
  const last = doc.getNumberOfPages();
  const pages = last - first + 1;
  const printed = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  for (let n = 1; n <= pages; n++) {
    const i = first + n - 1;
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
    if (n > 1) {
      doc.text(clean(`${schoolName} - ${title}`), M, M);
      doc.setDrawColor(...LINE); doc.line(M, M + 2, pageW - M, M + 2);
    }
    doc.setDrawColor(...LINE); doc.line(M, pageH - M + 1, pageW - M, pageH - M + 1);
    doc.text(clean(`${schoolName} - printed ${printed}`), M, pageH - M + 5);
    doc.text(`Page ${n} of ${pages}`, pageW - M, pageH - M + 5, { align: "right" });
  }
  doc.setPage(last);
}
