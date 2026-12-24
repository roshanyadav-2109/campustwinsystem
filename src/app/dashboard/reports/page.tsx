import { chosenChildCookie } from "@/lib/chosen-child-server";
import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT, getT } from "@/i18n/server";
import { higherWords } from "@/i18n/translate";
import { fmtMonth } from "@/i18n/format";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { ReportControls } from "@/components/report/report-controls";
import { ReportsHead } from "@/components/lead/reports";
import { EverySection, OneSection, OneStudent } from "@/components/lead/report-views";
import { Empty, PageHead } from "@/ui/parts";
import { ReportCard } from "@/components/report/monthly-report-card";
import type { XlsxExport } from "@/components/report/report-downloads";
import { getMyChildren } from "@/lib/data/analytics";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import {
  getStudentReport, getStudentExamReport, getClassReport, getClassExamReport,
  getSectionExamNames, getSchoolExamNames, getSchoolReport, getYearBounds, monthBounds,
  type StudentReport, type ClassReportRow, type SchoolReportSection,
} from "@/lib/data/report";
import { studentCardPdf, classListPdf, schoolListPdf, reportPdfFor } from "@/lib/pdf-report";
import { numParam, strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const str = strParam;
const thisMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).slice(0, 7);
type ReportType = "monthly" | "yearly" | "exam";
type Sort = "roll" | "marks";

const byRollOrMarks = (sort: Sort) => (a: ClassReportRow, b: ClassReportRow) => sort === "marks"
  ? (b.avg ?? -1) - (a.avg ?? -1)
  : (a.roll ?? Number.MAX_SAFE_INTEGER) - (b.roll ?? Number.MAX_SAFE_INTEGER);

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/reports");
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;
  const { t, locale } = await getDashT();
  const month = str(sp.month) ?? thisMonth();
  // PDFs are always in English (the built-in PDF fonts cannot draw Hindi/Bengali).
  const monthEn = fmtMonth("en", `${month}-01`);

  // ---- Owner: their own / their child's monthly report card ----
  if (session.role === "student" || session.role === "guardian") {
    let studentId = session.studentId;
    let children: { id: number; full_name: string; admission_no: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      { const asked = num(sp.child) ?? await chosenChildCookie(); studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null; }
    }
    if (!studentId) return <EmptyState title={t("common.noData")} />;
    const { start, end } = monthBounds(month);
    const r = await getStudentReport(studentId, start, end);
    return (
      <div>
        <PageHeader title={t("nav.monthlyReport")} description="Attendance and marks for one month." />
        {session.role === "guardian" && children.length > 1 && (
          <div className="seg no-print mb-3 flex flex-wrap gap-2">
            {children.map((c) => (
              <Link prefetch={false} key={c.id} href={`/dashboard/reports?child=${c.id}&month=${month}`} className={`rounded-sm border px-3 py-1.5 text-[13px] font-medium ${c.id === studentId ? "border-[#2a5ee0] bg-[#f4f5f5] text-[#2a5ee0] font-semibold" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]"}`}>{c.full_name}</Link>
            ))}
          </div>
        )}
        <ReportControls month={month} pdf={reportPdfFor(studentCardPdf(r, { kind: "monthly", period: monthEn, yearName: "" }), session.school.edition)} />
        <ReportCard report={r} periodLabel={fmtMonth(locale, `${month}-01`)} />
      </div>
    );
  }

  // ---- Staff: monthly / yearly / exam report, class or student detail ----
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return (<div><PageHead title={t("report.title")} /><Empty icon="exams" title={t("common.noData")} /></div>);
  }
  const yearId = num(sp.year) ?? scope.currentYearId;
  const yearName = scope.years.find((y) => y.id === yearId)?.name ?? (await getCurrentYear())?.name ?? "";
  const type: ReportType = str(sp.type) === "yearly" ? "yearly" : str(sp.type) === "exam" ? "exam" : "monthly";
  const sort: Sort = str(sp.sort) === "marks" ? "marks" : "roll";
  const showAtt = type !== "exam";
  const periodFor = (examName: string | null, monthLabel: string) =>
    type === "exam" ? (examName ?? "—") : type === "yearly" ? yearName : monthLabel;

  // ---- Whole school (office / principal): every section at once ----
  if (session.seesAll && str(sp.section) === "all") {
    const exams = type === "exam" ? await getSchoolExamNames(yearId) : [];
    const examName = str(sp.exam) ?? (type === "exam" ? exams[0] ?? null : null);
    const range = type === "yearly" ? await getYearBounds(yearId) : monthBounds(month);
    const sections: SchoolReportSection[] = type === "exam" && !examName ? [] : await getSchoolReport(
      yearId, scope.sections,
      type === "exam" ? { kind: "exam", examName: examName! } : { kind: "range", start: range.start, end: range.end, yearly: type === "yearly" },
    );
    for (const s of sections) s.rows.sort(byRollOrMarks(sort));
    const { xlsx, pdf } = wholeFiles(sections, { t, showAtt, edition: session.school.edition, kind: type, yearName, periodLabel: periodFor(examName, fmtMonth(locale, `${month}-01`)), periodEn: periodFor(examName, monthEn) });
    const hrefFor = (id: number) => `/dashboard/reports?${new URLSearchParams({ ...asked(sp), section: String(id) })}`;
    return (
      <div>
        <ReportsHead title={t("report.title")} whole years={scope.years} sections={scope.sections} yearId={yearId} sectionId="all" type={type} view="overview" month={month} examName={examName} exams={exams} students={[]} studentId={null} sort={sort} xlsx={xlsx} pdf={pdf} />
        <EverySection sections={sections} showAtt={showAtt} edition={session.school.edition} hrefFor={hrefFor} none={type === "exam" && !exams.length ? higherWords("No exam has marks yet this school year.", session.school.edition) : t("common.noData")} />
      </div>
    );
  }

  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections[0];
  const sectionLabel = `${section.class_name}-${section.name}`;
  const view = str(sp.view) === "student" ? "student" : "overview";
  const roster = await getSectionStudents(section.id, yearId);
  const exams = type === "exam" ? await getSectionExamNames(section.id, yearId) : [];
  const examName = str(sp.exam) ?? (type === "exam" ? exams[0] ?? null : null);
  const studentId = num(sp.student) ?? (view === "student" ? roster[0]?.id ?? null : null);

  const periodLabel = periodFor(examName, fmtMonth(locale, `${month}-01`));
  const periodEn = periodFor(examName, monthEn);

  // Resolve the date range for monthly/yearly reports.
  const range = type === "yearly" ? await getYearBounds(yearId) : monthBounds(month);

  // ---- Student detail: one pupil's report card ----
  if (view === "student") {
    let report: StudentReport | null = null;
    if (studentId) {
      report = type === "exam"
        ? (examName ? await getStudentExamReport(studentId, yearId, examName) : null)
        : await getStudentReport(studentId, range.start, range.end);
    }
    const pdf = report ? reportPdfFor(studentCardPdf(report, { kind: type, period: periodEn, yearName, section: sectionLabel }), session.school.edition) : undefined;
    return (
      <div>
        <ReportsHead title={roster.find((s) => s.id === studentId)?.name ?? t("report.title")} back={{ href: `/dashboard/reports?${new URLSearchParams({ ...asked(sp), section: String(section.id) })}`, label: `${t("common.class")} ${sectionLabel}` }}
          whole={session.seesAll} years={scope.years} sections={scope.sections} yearId={yearId} sectionId={section.id} type={type} view={view} month={month} examName={examName} exams={exams}
          students={roster.map((s) => ({ id: s.id, name: s.name }))} studentId={studentId} sort="roll" pdf={pdf} />
        {report ? <OneStudent report={report} period={periodLabel} />
          : <Empty icon={type === "exam" && !exams.length ? "exams" : "students"} title={type === "exam" && !exams.length ? t("common.noData") : t("x.reportPickStudent")} />}
      </div>
    );
  }

  // ---- Class detail: every pupil in the section ----
  let rows: ClassReportRow[] = [];
  if (type === "exam") { if (examName) rows = await getClassExamReport(section.id, yearId, examName); }
  else rows = await getClassReport(section.id, yearId, range.start, range.end);

  // Order: by roll number (register order) or by average marks, highest first.
  rows = [...rows].sort(byRollOrMarks(sort));

  const headers = ["#", t("common.student"), t("report.avgMarks"), ...(showAtt ? [t("attendance.percent")] : [])];
  const xlsx: XlsxExport = {
    filename: `${sectionLabel} ${periodLabel}`,
    sheetName: sectionLabel,
    headers,
    rows: rows.map((r) => [r.roll ?? "", r.name, r.avg ?? "", ...(showAtt ? [r.attPct ?? ""] : [])] as (string | number | null)[]),
  };
  const pdf = reportPdfFor(classListPdf(rows, { kind: type, period: periodEn, yearName, section: sectionLabel, showAtt }), session.school.edition);
  const cards = { sectionId: section.id, yearId, type, month, examName, section: sectionLabel, period: periodEn, yearName };
  // Each name opens that pupil's own report card, with the same report type and period.
  const cardHref = (studentId: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "student" && k !== "view") q.set(k, v);
    q.set("section", String(section.id)); q.set("view", "student"); q.set("student", String(studentId));
    return `/dashboard/reports?${q.toString()}`;
  };

  return (
    <div>
      <ReportsHead title={t("report.title")} whole={session.seesAll} years={scope.years} sections={scope.sections} yearId={yearId} sectionId={section.id} type={type} view={view} month={month} examName={examName} exams={exams}
        students={roster.map((s) => ({ id: s.id, name: s.name }))} studentId={null} sort={sort} xlsx={xlsx} pdf={pdf} cards={cards} />
      <OneSection rows={rows} showAtt={showAtt} hrefFor={cardHref} none={t("common.noData")} />
    </div>
  );
}

// the filters as they are, for a link to another section or back to the whole class
const asked = (sp: Record<string, string | string[] | undefined>) => Object.fromEntries(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && !["student", "view", "section"].includes(e[0])));

type T = Awaited<ReturnType<typeof getT>>["t"];

// The files for every section at once: a workbook with a sheet per class, and the list as a PDF.
function wholeFiles(sections: SchoolReportSection[], { t, showAtt, edition, kind, yearName, periodLabel, periodEn }: { t: T; showAtt: boolean; edition: string; kind: ReportType; yearName: string; periodLabel: string; periodEn: string }) {
  const classes: { name: string; sections: SchoolReportSection[] }[] = [];
  for (const s of sections) {
    const last = classes[classes.length - 1];
    if (last && last.name === s.className) last.sections.push(s);
    else classes.push({ name: s.className, sections: [s] });
  }
  const colClass = t("common.class"), colSection = t("common.section"), colStudent = t("common.student");
  const listHeaders = [colClass, colSection, "Roll", colStudent, t("report.avgMarks"), ...(showAtt ? [t("attendance.percent")] : [])];
  const listRow = (s: SchoolReportSection, r: ClassReportRow) =>
    [s.className, s.sectionName, r.roll ?? "", r.name, r.avg ?? "", ...(showAtt ? [r.attPct ?? ""] : [])] as (string | number | null)[];
  const allRows = sections.flatMap((s) => s.rows.map((r) => listRow(s, r)));

  const xlsx: XlsxExport | undefined = sections.length ? {
    filename: higherWords(`Whole school ${periodLabel}`, edition),
    headers: listHeaders,
    rows: allRows,
    sheets: [
      { name: "All students", headers: listHeaders, rows: allRows },
      {
        name: "Section summary",
        headers: [colClass, colSection, "Students", "Section average %", ...(showAtt ? ["Section attendance %"] : [])],
        rows: sections.map((s) => [s.className, s.sectionName, s.rows.length, s.avg ?? "", ...(showAtt ? [s.attPct ?? ""] : [])]),
      },
      ...classes.map((c) => ({
        name: `Class ${c.name}`,
        headers: listHeaders,
        rows: c.sections.flatMap((s) => s.rows.map((r) => listRow(s, r))),
      })),
    ],
  } : undefined;
  const pdf0 = sections.length ? schoolListPdf(sections, { kind, period: periodEn, yearName, showAtt }) : undefined;
  const pdf = pdf0 && { ...pdf0, filename: higherWords(pdf0.filename, edition), title: higherWords(pdf0.title, edition), meta: pdf0.meta.map((m) => higherWords(m, edition)) };
  return { xlsx, pdf };
}
