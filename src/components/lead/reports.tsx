"use client";
// Reports for the staff: the page's title with its files (Excel, PDF, everybody's report cards, print) and its filters. The same
// addresses as before: ?year, ?section (or "all"), ?type, ?view, ?month, ?exam, ?student, ?sort.
import { usePathname, useSearchParams } from "next/navigation";
import { useInst, useT } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { useNavigate } from "@/components/nav-progress";
import { Notice, useAct } from "@/components/student/records";
import type { ClassCardsExport, XlsxExport } from "@/components/report/report-downloads";
import { classReportCards } from "@/app/dashboard/reports/actions";
import { downloadPdf, downloadPdfBook, type PdfDoc } from "@/lib/pdf";
import { reportPdfFor, studentCardPdf } from "@/lib/pdf-report";
import { downloadWorkbook, downloadXlsx } from "@/lib/xlsx";
import type { SectionOpt, YearOpt } from "@/lib/data/scope";
import { Btn, Filter, FilterBar, FilterDate, PageHead } from "@/ui/parts";

export function ReportsHead({ title, back, years, sections, yearId, sectionId, whole, type, view, month, examName, exams, students, studentId, sort, xlsx, pdf, cards }: {
  title: string; /** from one student to the whole class */ back?: { href: string; label: string };
  years: YearOpt[]; sections: SectionOpt[]; yearId: number; sectionId: number | "all"; /** may open every section at once */ whole: boolean;
  type: "monthly" | "yearly" | "exam"; view: "overview" | "student"; month: string; examName: string | null; exams: string[];
  students: { id: number; name: string }[]; studentId: number | null; sort: "roll" | "marks"; xlsx?: XlsxExport; pdf?: PdfDoc; cards?: ClassCardsExport;
}) {
  const t = useT(), inst = useInst(), navigate = useNavigate(), path = usePathname(), params = useSearchParams();
  const { pending, make, said, hush } = useAct();
  const go = (x: Record<string, string>, drop: string[] = []) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(x)) if (v) next.set(k, v); else next.delete(k);
    for (const k of drop) next.delete(k);
    navigate(`${path}?${next.toString()}`);
  };
  const book = () => make(async () => {
    const r = await classReportCards(cards!);
    if (!r.ok) return r.error;
    if (!r.cards.length) return "There are no students in this class.";
    await downloadPdfBook(r.cards.map((c) => reportPdfFor(studentCardPdf(c, { kind: cards!.type, period: cards!.period, yearName: cards!.yearName, section: cards!.section }), inst)), `Report cards ${cards!.section} ${cards!.period}`);
  });
  const all = sectionId === "all";
  return (
    <>
      <PageHead title={title} back={back}>
        <Btn icon="print" onClick={() => window.print()}>Print</Btn>
        {xlsx && <Btn data-excel="" onClick={() => { if (xlsx.sheets?.length) downloadWorkbook(xlsx.filename, xlsx.sheets); else downloadXlsx(xlsx.filename, xlsx.headers, xlsx.rows, xlsx.sheetName); }}>{t("x.downloadExcel")}</Btn>}
        {cards && <Btn disabled={pending} onClick={book}>{pending ? "Making the PDF" : "All report cards"}</Btn>}
        {pdf && <Btn kind="primary" icon="download" disabled={pending} onClick={() => make(() => downloadPdf(pdf).then(() => undefined))}>Download PDF</Btn>}
      </PageHead>
      <FilterBar label="Report filters" className="no-print">
        <Filter label={t("common.year")} value={String(yearId)} onChange={(v) => go({ year: v })} options={years.map((y) => ({ value: String(y.id), label: y.name }))} />
        <Filter label={t("common.section")} value={String(sectionId)} onChange={(v) => go({ section: v }, v === "all" ? ["student", "view"] : ["student"])}
          options={[...(whole ? [{ value: "all", label: higherWords("Whole school", inst) }] : []), ...sections.map((s) => ({ value: String(s.id), label: `${s.class_name}-${s.name}` }))]} />
        <Filter label={t("report.type")} value={type} onChange={(v) => go({ type: v })} options={[{ value: "monthly", label: t("report.monthly") }, { value: "yearly", label: t("report.yearly") }, { value: "exam", label: t("report.examwise") }]} />
        {type === "monthly" && <FilterDate type="month" label={t("report.month")} value={month} onChange={(v) => go({ month: v })} />}
        {type === "exam" && <Filter label={t("report.exam")} value={examName ?? ""} disabled={!exams.length} onChange={(v) => go({ exam: v })} options={exams.map((n) => ({ value: n, label: n }))} />}
        {!all && <Filter label="Student" value={view === "student" ? String(studentId ?? "") : ""} changed={view === "student"} disabled={!students.length} onChange={(v) => (v ? go({ view: "student", student: v }) : go({}, ["view", "student"]))}
          options={[{ value: "", label: "Everyone" }, ...students.map((s) => ({ value: String(s.id), label: s.name }))]} />}
        {view === "overview" && <Filter label={t("report.order")} value={sort} onChange={(v) => go({ sort: v })} options={[{ value: "roll", label: t("report.byRoll") }, { value: "marks", label: t("report.byMarks") }]} />}
      </FilterBar>
      <Notice said={said} onClose={hush} />
    </>
  );
}
