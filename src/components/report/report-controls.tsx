"use client";
import { useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { useT } from "@/i18n/provider";
import { downloadPdf, type PdfDoc } from "@/lib/pdf";
import { useNavigate } from "@/components/nav-progress";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Filter, FilterBar, FilterDate } from "@/ui/parts";
import { Icon } from "@/ui/kit";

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
        <FilterDate type="month" label={t("report.month")} value={month} onChange={setMonth} />
      </FilterBar>
      {failed && <p role="alert" className="kc-warn mb-4"><Icon name="warning-circle" size={18} />The PDF could not be made. Try again, or use Print.</p>}
    </div>
  );
}
