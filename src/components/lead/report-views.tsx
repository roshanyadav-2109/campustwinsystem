// What a report shows: every section, one section, or one student. On paper a student's report carries the institution's head.
import { getDashT } from "@/i18n/server";
import { fmtDate } from "@/i18n/format";
import { higherWords } from "@/i18n/translate";
import { SchoolEmblem } from "@/components/brand";
import { SCHOOL } from "@/lib/school";
import type { ClassReportRow, SchoolReportSection, StudentReport } from "@/lib/data/report";
import { None, Records, type RecordRow } from "@/components/student/record-list";
import { Figures, num, pct } from "@/components/lead/parts";
import { Bar, Change } from "@/ui/kit";
import tb from "@/components/teacher/teacher.module.css";
import { Face } from "@/ui/parts";

const NEED = 75;
const Att = ({ v }: { v: number | null }) => (v == null ? null : <b className={`tabular-nums ${v < NEED ? "text-[var(--k-alert)]" : ""}`}>{pct(v)}</b>);
const mean = (a: (number | null)[]) => { const v = a.filter((x): x is number => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

export async function EverySection({ sections, showAtt, edition, none, hrefFor }: { sections: SchoolReportSection[]; showAtt: boolean; edition: string; none: string; hrefFor: (sectionId: number) => string }) {
  const { t } = await getDashT();
  const all = sections.flatMap((s) => s.rows), att = mean(all.map((r) => r.attPct)), avg = mean(all.map((r) => r.avg));
  if (!sections.length) return <None>{none}</None>;
  return (
    <>
      <Figures items={[
        { title: "Students", value: num(all.length) }, { title: "Sections", value: num(sections.length) },
        avg != null && { title: higherWords("School average", edition), value: pct(avg) },
        showAtt && att != null && { title: higherWords("School attendance", edition), value: pct(att), bad: att < NEED, graph: <Bar pct={att} mark={NEED} bad={att < NEED} label={`${pct(att)} attended, ${NEED}% needed`} /> },
      ]} />
      <Records label="Every section" size={80} none={none}
        columns={[{ label: t("common.class"), width: "22%" }, { label: t("common.section"), width: "18%" }, { label: "Students", align: "right" }, { label: t("report.avgMarks"), align: "right" }, ...(showAtt ? [{ label: t("attendance.percent"), align: "right" as const }] : [])]}
        rows={sections.map((s): RecordRow => ({ id: s.sectionId, name: `${s.className}-${s.sectionName}`, group: s.className, href: hrefFor(s.sectionId), cells: [s.className, s.sectionName, s.rows.length, pct(s.avg) ?? "", ...(showAtt ? [<Att key="a" v={s.attPct} />] : [])] }))} />
    </>
  );
}

export async function OneSection({ rows, showAtt, none, hrefFor }: { rows: ClassReportRow[]; showAtt: boolean; none: string; hrefFor: (studentId: number) => string }) {
  const { t } = await getDashT();
  return (
    <Records label={t("report.title")} size={100} none={none} search={rows.length > 12 ? "Find a student" : undefined}
      columns={[{ label: "Roll", width: "10%" }, { label: t("common.student"), width: "46%" }, { label: t("report.avgMarks"), align: "right" }, ...(showAtt ? [{ label: t("attendance.percent"), align: "right" as const }] : [])]}
      rows={rows.map((r): RecordRow => ({ id: r.id, name: r.name, href: hrefFor(r.id), cells: [r.roll ?? "", <span key="n" className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</span>, pct(r.avg) ?? "", ...(showAtt ? [<Att key="a" v={r.attPct} />] : [])] }))} />
  );
}

export async function OneStudent({ report: r, period }: { report: StudentReport; period: string }) {
  const { t, locale } = await getDashT();
  const att = r.attendance, marks = r.marks;
  return (
    <div>
      <div className="mb-5 hidden items-center gap-3 print:flex">
        <SchoolEmblem size={44} />
        <div className="flex-1"><div className="text-[16px] font-semibold">{SCHOOL.fullName}</div><div>{t("report.title")}, {period}</div></div>
        <div className="text-right"><div className="font-semibold">{r.student?.full_name}</div><div>{r.student?.admission_no}</div></div>
      </div>
      {(att?.pct != null || marks.length > 0) && <Figures items={[
        att?.pct != null && { title: t("report.attendance"), value: pct(att.pct), bad: att.pct < NEED, word: `${att.present}/${att.total} days`, graph: <Bar pct={att.pct} mark={NEED} bad={att.pct < NEED} label={`${pct(att.pct)}, ${NEED}% needed`} /> },
        marks.length > 0 && { title: t("report.avgMarks"), value: pct(mean(marks.map((m) => Number(m.percent)))) },
      ]} />}
      {marks.length === 0 ? <None>{t("common.noData")}</None> : (
        <table className={`w-full text-left ${tb.table}`} aria-label={t("report.marks")}>
          <thead><tr><th>{t("common.subject")}</th><th>{t("marks.assessment")}</th><th className="text-right">Marks</th><th className="text-center">{t("progress.band")}</th><th className="text-right">Change</th></tr></thead>
          <tbody>{marks.map((m, i) => (
            <tr key={i}>
              <th scope="row" className="font-normal">{marks[i - 1]?.subject_name === m.subject_name ? <span className="sr-only">{m.subject_name}</span> : m.subject_name}</th><td>{m.assessment_name}</td>
              <td className={`text-right tabular-nums ${m.percent < 33 ? "font-semibold text-[var(--k-alert)]" : ""}`}>{pct(m.percent)}</td><td className="text-center">{m.band ?? ""}</td>
              <td className="text-right">{m.delta ? <Change by={String(Math.abs(Math.round(Number(m.delta) * 10) / 10))} up={Number(m.delta) > 0} /> : ""}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {r.notices.length > 0 && (
        <section className="mt-9"><h2 className="ct-h2 mb-3">{t("report.noticesSent")}</h2>
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th className="w-[18%]">Date</th><th>Notice</th></tr></thead>
            <tbody>{r.notices.map((n, i) => <tr key={i}><th scope="row" className="whitespace-nowrap font-normal">{fmtDate(locale, n.published_at, { day: "numeric", month: "short" })}</th><td>{n.title}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
