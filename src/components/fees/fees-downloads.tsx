"use client";
import { useState } from "react";
import { downloadXlsx } from "@/lib/xlsx";
import { downloadPdf, downloadPdfBook, type PdfDoc } from "@/lib/pdf";
import { Btn, Note, Select } from "@/ui/parts";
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
    <span className="inline-flex flex-col items-start gap-1">
      <Btn kind={big ? "primary" : "secondary"} size={big ? 32 : 28} icon="printer" onClick={save} disabled={busy} aria-busy={busy} aria-label={`${label}, receipt ${receipt.receiptNo}`}>{busy ? "Making PDF" : label}</Btn>
      {failed && <Note ok={false}>Couldn&apos;t make the PDF. Try again.</Note>}
    </span>
  );
}

// Download the dues list on screen as an Excel sheet.
export function DuesExcelButton({ rows, label }: { rows: DueRow[]; label: string }) {
  return (
    <Btn icon="download-simple" disabled={!rows.length}
      onClick={() => downloadXlsx(
        `Fee dues ${label}`,
        ["Student", "Admission no.", "Class", "Open invoices", "Pending (Rs.)", "Oldest due date", "Overdue", ...(rows.some((r) => r.parentPhone) ? ["Parent phone"] : [])],
        rows.map((r) => [r.name, r.admissionNo, r.classLabel, r.invoices, r.pending, fmtDay(r.oldestDue), r.overdue ? "Yes" : "No", ...(rows.some((x) => x.parentPhone) ? [r.parentPhone ?? ""] : [])]),
        "Dues",
      )}>Excel</Btn>
  );
}

// The parents' phone numbers of the filtered dues list, one per line, for pasting into a phone or a sheet.
export function CopyNumbersButton({ rows }: { rows: DueRow[] }) {
  const [copied, setCopied] = useState<number | null>(null);
  const numbers = [...new Set(rows.map((r) => r.parentPhone).filter((p): p is string => !!p))];
  if (!numbers.length) return null;
  return (
    <Btn icon="copy" onClick={() => { void navigator.clipboard?.writeText(numbers.join("\n")).then(() => setCopied(numbers.length)).catch(() => setCopied(-1)); }}>
      {copied === null ? `Copy ${numbers.length} phone ${numbers.length === 1 ? "number" : "numbers"}` : copied < 0 ? "Couldn't copy" : `Copied ${copied}`}
    </Btn>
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
  return <Btn icon="printer" disabled={!rows.length || busy} onClick={make}>{busy ? "Making PDF" : "Demand notices"}</Btn>;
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

/** In a side panel: the financial year, then the certificate as a PDF. */
export function TuitionCertificateForm({ studentId }: { studentId: number }) {
  const years = financialYears();
  const [fy, setFy] = useState(years[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function make() {
    setBusy(true); setError(null);
    try {
      setError(await tuitionCertificate(studentId, fy));
    } catch (e) { console.error(e); setError("Couldn't make the PDF. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <label className="block"><span className="ct-label mb-1.5 block">Financial year</span>
        <Select value={fy} onChange={(e) => setFy(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{`${y}-${String((y + 1) % 100).padStart(2, "0")}`}</option>)}</Select></label>
      <Btn kind="primary" icon="download-simple" disabled={busy} onClick={make}>{busy ? "Making PDF" : "Download the certificate"}</Btn>
      {error && <Note ok={false}>{error}</Note>}
    </div>
  );
}
