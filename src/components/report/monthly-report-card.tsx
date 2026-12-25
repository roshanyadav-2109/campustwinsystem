import { getDashT } from "@/i18n/server";
import { fmtDate } from "@/i18n/format";
import { Change, Insight, InsightRow } from "@/ui/kit";
import { Bar } from "@/ui/marks";
import { SchoolEmblem } from "@/components/brand";
import { SCHOOL } from "@/lib/school";
import type { StudentReport } from "@/lib/data/report";

// A student's report for a month, a year or one exam (periodLabel says which), in the approved layout (owner, 25 Dec 2026):
// first the figures that answer "how did it go", then the marks and the notices in plain tables. The school's heading
// prints on paper only. Attendance shows only when the report carries it (not for exams).
const NEED = 75;
const one = (n: number) => `${Math.round(n * 10) / 10}%`;

export async function ReportCard({ report, periodLabel }: { report: StudentReport; periodLabel: string }) {
  const { locale } = await getDashT();
  const r = report, att = r.attendance;
  const avg = r.marks.length ? r.marks.reduce((a, m) => a + Number(m.percent), 0) / r.marks.length : null;
  const day = (iso: string) => fmtDate(locale, iso, { day: "numeric", month: "short" });
  return (
    <div className="print-area">
      <div className="mb-5 hidden items-center gap-3 print:flex">
        <SchoolEmblem size={44} />
        <div className="flex-1"><b className="block text-[16px]">{SCHOOL.fullName}</b>Report, {periodLabel}</div>
        <div className="text-right"><b className="block">{r.student?.full_name}</b><span className="tabular-nums">{r.student?.admission_no}</span></div>
      </div>

      <InsightRow>
        {att && (
          <Insight title="Attendance" figure={att.pct != null ? one(att.pct) : "Not marked"} bad={att.pct != null && att.pct < NEED} word={att.total ? `${att.present} of ${att.total} days` : undefined}>
            {att.pct != null && <Bar pct={att.pct} mark={NEED} bad={att.pct < NEED} label={`${one(att.pct)} attended, ${NEED}% needed`} />}
          </Insight>
        )}
        <Insight title="Average marks" figure={avg != null ? one(avg) : "No marks yet"} word={r.marks.length ? `${r.marks.length} ${r.marks.length === 1 ? "mark" : "marks"} in ${periodLabel}` : undefined}>
          {avg != null && <Bar pct={avg} label={`Average marks ${one(avg)}`} />}
        </Insight>
        <Insight title="Notices sent" figure={String(r.notices.length)} word={`in ${periodLabel}`} />
      </InsightRow>

      {r.marks.length > 0 && (
        <section className="mb-9">
          <h2 className="ct-h2 mb-3">Marks</h2>
          <div className="overflow-x-auto"><table className="w-full text-left">
            <thead><tr><th>Subject</th><th>Exam</th><th className="text-right">Marks</th><th>Grade</th><th className="text-right">Since the exam before</th></tr></thead>
            <tbody>{r.marks.map((m, i) => (
              <tr key={i}>
                <th scope="row" className="font-normal">{m.subject_name}</th><td>{m.assessment_name}</td>
                <td className="text-right font-semibold tabular-nums">{one(Number(m.percent))}</td><td>{m.band ?? ""}</td>
                <td className="text-right">{m.delta ? <Change by={`${Math.abs(Math.round(m.delta * 10) / 10)} points`} up={m.delta > 0} /> : m.delta === 0 ? "Same" : ""}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}

      {r.notices.length > 0 && (
        <section>
          <h2 className="ct-h2 mb-3">Notices sent</h2>
          <div className="overflow-x-auto"><table className="w-full text-left">
            <colgroup><col style={{ width: 140 }} /><col /></colgroup>
            <thead><tr><th>Date</th><th>Notice</th></tr></thead>
            <tbody>{r.notices.map((n, i) => <tr key={i}><th scope="row" className="font-normal tabular-nums">{day(n.published_at)}</th><td>{n.title}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}
