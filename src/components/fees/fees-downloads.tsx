"use client";
import { useState } from "react";
import { downloadXlsx } from "@/lib/xlsx";
import { downloadPdf, downloadPdfBook, type PdfDoc } from "@/lib/pdf";
import { Icon } from "@/ui/icon";
import { getTuitionCertificate } from "@/app/dashboard/fees/actions";
import { fmtDay, receiptPdf, round2, todayIST, type DueRow, type ReceiptData } from "@/components/fees/shared";

// Download one receipt as a PDF. `big` is the one main action after a payment is saved.
export function ReceiptButton({ receipt, label = "Receipt", big = false }: { receipt: ReceiptData; label?: string; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await downloadPdf(receiptPdf(receipt)); }
    catch (e) { console.error(e); setFailed(true); }
    finally { setBusy(false); }
  }
  return (
    <span className={`inline-flex flex-col ${big ? "items-start" : "items-end"}`}>
      <button type="button" className={big ? `ct-btn ct-btn-primary h-10! px-5! text-[14px]!` : "ct-btn ct-btn-28"} onClick={save} disabled={busy} aria-busy={busy} aria-label={`${label}, receipt ${receipt.receiptNo}`}>
        <Icon name="print" size={big ? 16 : 14} /> {busy ? "Making PDF" : label}
      </button>
      {failed && <span role="alert" className="mt-1 text-[12px] text-[var(--ct-bad)]">Could not make the PDF. Try again.</span>}
    </span>
  );
}

// Download the dues list on screen as an Excel sheet.
export function DuesExcelButton({ rows, label }: { rows: DueRow[]; label: string }) {
  return (
    <button type="button" className="ct-btn" disabled={!rows.length}
      onClick={() => downloadXlsx(
        `Fee dues ${label}`,
        ["Student", "Admission no.", "Class", "Open invoices", "Pending (Rs.)", "Oldest due date", "Overdue", ...(rows.some((r) => r.parentPhone) ? ["Parent phone"] : [])],
        rows.map((r) => [r.name, r.admissionNo, r.classLabel, r.invoices, r.pending, fmtDay(r.oldestDue), r.overdue ? "Yes" : "No", ...(rows.some((x) => x.parentPhone) ? [r.parentPhone ?? ""] : [])]),
        "Dues",
      )}>
      <Icon name="download" size={14} /> Excel
    </button>
  );
}

// The parents' phone numbers of the filtered dues list, one per line, for pasting into a phone or a sheet.
export function CopyNumbersButton({ rows }: { rows: DueRow[] }) {
  const [copied, setCopied] = useState<number | null>(null);
  const numbers = [...new Set(rows.map((r) => r.parentPhone).filter((p): p is string => !!p))];
  if (!numbers.length) return null;
  return (
    <button type="button" className="ct-btn" onClick={() => { void navigator.clipboard?.writeText(numbers.join("\n")).then(() => setCopied(numbers.length)).catch(() => setCopied(-1)); }}>
      {copied === null ? `Copy ${numbers.length} phone ${numbers.length === 1 ? "number" : "numbers"}` : copied < 0 ? "Could not copy" : `Copied ${copied}`}
    </button>
  );
}

const rs = (n: number) => `Rs. ${round2(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// One demand notice per student on the list, in a single PDF to print.
export function DemandNoticesButton({ rows, label }: { rows: DueRow[]; label: string }) {
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    try {
      const today = todayIST(), payBy = addDays(today, 7);
      const docs: PdfDoc[] = rows.map((r) => ({
        filename: `Fee demand ${r.name}`, title: "Fee demand notice", meta: [`Date: ${fmtDay(today)}`],
        blocks: [
          { kind: "facts", items: [["Student", r.name], ["Admission no.", r.admissionNo], ["Class", r.classLabel]] },
          { kind: "text", lines: ["Dear parent,", "The following fees are pending. Please pay them at the office by the date below. Please ignore this notice if you have paid in the last few days."] },
          { kind: "table", heading: "Pending fees", headers: ["Bill", "Due date", "Balance"], right: [2],
            rows: [...r.items.map((i) => [i.title, fmtDay(i.dueDate), rs(i.balance)]), ["Total pending", "", rs(r.pending)]] },
          { kind: "facts", items: [["Please pay by", fmtDay(payBy)]] },
          { kind: "text", lines: ["Accounts office"] },
        ],
      }));
      await downloadPdfBook(docs, `Fee demand notices ${label}`);
    } finally { setBusy(false); }
  }
  return <button type="button" className="ct-btn" disabled={!rows.length || busy} onClick={make}><Icon name="print" size={14} /> {busy ? "Making PDF" : "Demand notices"}</button>;
}

// Financial years from April: the current one and the three before it.
export function financialYears() {
  const t = todayIST(); const y = Number(t.slice(0, 4)); const start = Number(t.slice(5, 7)) >= 4 ? y : y - 1;
  return [0, 1, 2, 3].map((i) => start - i);
}

/** Makes and downloads the fee certificate of a financial year. Says what is wrong, or null when it worked. */
export async function tuitionCertificate(studentId: number, fy: number): Promise<string | null> {
  const r = await getTuitionCertificate({ studentId, fyStartYear: fy });
  if (!r.ok) return r.error;
  await downloadPdf({
    filename: `Fee certificate ${r.name} ${r.fy}`, title: "Fee certificate", meta: [`Financial year ${r.fy} (1 April ${fy} to 31 March ${fy + 1})`, `Date: ${fmtDay(todayIST())}`],
    blocks: [
      { kind: "facts", items: [["Student", r.name], ["Admission no.", r.admissionNo], ...(r.parents.length ? [["Parent or guardian", r.parents.join(", ")] as [string, string]] : [])] },
      { kind: "table", headers: ["", "Amount"], right: [1], rows: [["Total fees paid in the year", rs(r.paid)], ["of which tuition fees", rs(r.tuition)]] },
      { kind: "text", lines: [
        `This is to certify that the fees shown above were paid to the institution for ${r.name} during the financial year ${r.fy}.`,
        "Tuition fees exclude transport, late fees and other charges. This certificate is issued for income tax purposes (section 80C).",
        "This is a computer generated certificate.",
      ] },
    ],
  });
  return null;
}

export function TuitionCertificateButton({ studentId }: { studentId: number }) {
  const years = financialYears();
  const [fy, setFy] = useState(years[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function make() {
    setBusy(true); setError(null);
    try {
      setError(await tuitionCertificate(studentId, fy));
    } catch (e) { console.error(e); setError("Could not make the PDF. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <select className="ct-select h-7! w-[104px] text-[12.5px]!" aria-label="Financial year for the fee certificate" value={fy} onChange={(e) => setFy(Number(e.target.value))}>
        {years.map((y) => <option key={y} value={y}>{`${y}-${String((y + 1) % 100).padStart(2, "0")}`}</option>)}
      </select>
      <button type="button" className="ct-btn ct-btn-28" disabled={busy} onClick={make}><Icon name="download" size={14} /> {busy ? "Making PDF" : "Fee certificate"}</button>
      {error && <span role="alert" className="text-[12px] text-[var(--ct-bad)]">{error}</span>}
    </span>
  );
}
