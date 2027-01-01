"use client";
import { useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { useT } from "@/i18n/provider";
import { downloadPdf, type PdfDoc } from "@/lib/pdf";
import { useNavigate } from "@/components/nav-progress";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Filter, FilterBar } from "@/ui/parts";
import { Icon } from "@/ui/kit";

// the last twelve months, newest first (and the one asked for, if it is older): a plain list, not the browser's month box
const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function months(asked: string) {
  const now = new Date(), out: { value: string; label: string }[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1), v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ value: v, label: `${NAMES[d.getMonth()]} ${d.getFullYear()}` });
  }
  if (/^\d{4}-\d{2}$/.test(asked) && !out.some((o) => o.value === asked)) out.push({ value: asked, label: `${NAMES[Number(asked.slice(5)) - 1]} ${asked.slice(0, 4)}` });
  return out;
}

// The head of the monthly report for a student or a parent: the PDF, printing, and which child and month. None of it prints.
export function ReportControls({ title, month, pdf, family = [], studentId }: { title: string; month: string; pdf: PdfDoc; family?: { id: number; name: string }[]; studentId: number }) {
  const t = useT();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  function setMonth(v: string) {
    const next = new URLSearchParams(params.toString());
    if (v) next.set("month", v);
    navigate(`${pathname}?${next.toString()}`);
  }
  async function save() {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await downloadPdf(pdf); }
    catch (e) { console.error(e); setFailed(true); }
    finally { setBusy(false); }
  }

  return (
    <div className="no-print">
      <PageHeader title={title} actions={<>
        <Button variant="subtle" onClick={() => window.print()}><Icon name="printer" size={18} />Print</Button>
        <Button onClick={save} disabled={busy} aria-busy={busy}><Icon name="download-simple" size={18} />{busy ? "Making PDF" : "Download PDF"}</Button>
      </>} />
      <FilterBar>
        {family.length > 1 && <Filter label="Student" items={family.map((k) => ({ href: `/dashboard/reports?child=${k.id}&month=${month}`, label: k.name, active: k.id === studentId }))} />}
        <Filter label={t("report.month")} value={month} onChange={setMonth} options={months(month)} />
      </FilterBar>
      {failed && <p role="alert" className="kc-warn mb-4"><Icon name="warning-circle" size={18} />Couldn&apos;t make the PDF. Try again, or use Print.</p>}
    </div>
  );
}
