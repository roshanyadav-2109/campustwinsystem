"use client";
// One student's record for a teacher: where they stand, each subject now, every exam of a year, the graph, and notes by teachers.
import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { AreaTrend, Btn, Card, Columns, Empty, Filter, FilterBar, PageHead, fmtPct } from "@/ui/parts";
import { Change, FactsRow } from "@/ui/kit";
import { BlockTicks } from "@/ui/block-ticks";
import tb from "./teacher.module.css";
import { StaffName } from "@/ui/student-name";

type Data = Awaited<ReturnType<typeof import("@/lib/data/analytics").getStudentProgress>>;
type Standing = Awaited<ReturnType<typeof import("@/lib/data/analytics").getStudentStanding>>;
const one = (n: number | null | undefined) => (n == null ? null : fmtPct(Math.round(Number(n) * 10) / 10));

export function ProgressStudent({ data, standing, back, profile, higherEd }: { data: Data; standing: Standing; back: { href: string; label: string }; profile: string | null; higherEd: boolean }) {
  const { locale } = useI18n();
  const [yearId, setYearId] = useState(String(data.sessions[0]?.yearId ?? ""));
  const [subject, setSubject] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const word = higherEd ? "Course" : "Subject";
  const year = data.sessions.find((s) => String(s.yearId) === yearId) ?? data.sessions[0];
  // two to four subjects are ticked under the graph; more are chosen from the list beside its title
  const few = data.seriesSubjects.length > 1 && data.seriesSubjects.length <= 4;
  const codes = few ? ticked : subject ? [subject] : [];
  const shown = (code: string) => !few || !ticked.length || ticked.includes(code);
  // each exam as a point: one subject, or the mean of the subjects marked in it
  const pointsOf = (wanted: string[]) => data.chartData.flatMap((r) => {
    const v = (wanted.length ? wanted : data.seriesSubjects.map((s) => s.code)).map((c) => r[c]);
    const n = v.filter((x): x is number => typeof x === "number");
    return n.length ? [{ label: String(r.label), value: Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 10) / 10 }] : [];
  });
  const points = pointsOf(codes), drawn = pointsOf([]).length > 1;
  return (
    <div>
      <PageHead title={data.student?.full_name ?? "Student"} back={back}>{profile && <Btn href={profile}>Full profile</Btn>}</PageHead>
      {!data.hasData ? <Empty art="no-marks" icon="exams" title="No marks yet" /> : <>
        <FactsRow facts={[
          ["Average", one(data.currentAvg)],
          ["Rank in section", standing?.sectionRank && standing.sectionSize ? `${standing.sectionRank}/${standing.sectionSize}` : null], ["Section average", one(standing?.sectionAvg)],
          ["Rank in class", standing?.classRank && standing.classSize ? `${standing.classRank}/${standing.classSize}` : null], ["Class average", one(standing?.classAvg)],
          ["Admission no", data.student?.admission_no],
        ]} />
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>{word}</th><th>Latest</th><th>Change</th><th className="max-lg:hidden">Before</th><th>Grade</th></tr></thead>
          <tbody>{data.subjects.filter((s) => shown(s.code)).map((s) => {
            const d = s.delta == null ? 0 : Math.round(Number(s.delta) * 10) / 10;
            return <tr key={s.code}><th scope="row" className="font-normal">{s.name}</th><td className={`font-semibold tabular-nums ${s.latest < 33 ? "text-[var(--k-alert)]" : ""}`}>{one(s.latest)}</td><td>{d ? <Change by={String(Math.abs(d))} up={d > 0} /> : s.prev == null ? "" : "Same"}</td><td className="tabular-nums max-lg:hidden">{one(s.prev) ?? ""}</td><td>{s.band ?? ""}</td></tr>;
          })}</tbody>
        </table>

        {year && (
          <section className="mt-10">
            <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="ct-h2">Every exam</h2>
              {data.sessions.length > 1 && <FilterBar label="Exams of" className="mb-0!"><Filter label="Year" value={String(year.yearId)} onChange={setYearId} options={data.sessions.map((s) => ({ value: String(s.yearId), label: s.yearName }))} /></FilterBar>}</div>
            <div className="overflow-x-auto">
              <table className={`w-full text-left ${tb.table}`}>
                <thead><tr><th>{word}</th>{year.assessments.map((a) => <th key={a}>{a}</th>)}</tr></thead>
                <tbody>{year.subjects.filter((s) => shown(s.code)).map((s) => (
                  <tr key={s.code}><th scope="row" className="font-normal">{s.name}</th>{year.assessments.map((a) => {
                    const c = s.cells[a];
                    return <td key={a} className={`tabular-nums ${c && c.percent < 33 ? "font-semibold text-[var(--k-alert)]" : ""}`}>{c ? c.percent : ""}</td>;
                  })}</tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}

        {drawn && (
          <div className={`mt-10 grid items-start gap-4 ${data.yearOnYear.length > 1 ? "lg:grid-cols-[3fr_2fr]" : ""}`}>
            <Card title="Exam by exam" right={!few && <Filter label={word} value={subject} changed={!!subject} onChange={setSubject} options={[{ value: "", label: "All together" }, ...data.seriesSubjects.map((s) => ({ value: s.code, label: s.name }))]} />}>
              <AreaTrend label="Marks in each exam" height={200} cap={100} format={(n) => `${Math.round(n)}%`} points={points} />
              {few && <BlockTicks label={word} options={data.seriesSubjects.map((s) => ({ key: s.code, label: s.name }))} value={ticked} onChange={setTicked} />}
            </Card>
            {data.yearOnYear.length > 1 && <Card title="Year by year"><Columns label="Average each year" values height={200} format={(n) => `${Math.round(n)}%`} items={data.yearOnYear.map((y) => ({ key: y.year, label: y.year, value: y.avg }))} /></Card>}
          </div>
        )}
      </>}
      {data.observations.length > 0 && (
        <section className="mt-10">
          <h2 className="ct-h2 mb-3">Notes by teachers</h2>
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Date</th><th>Note</th><th className="max-lg:hidden">About</th><th className="max-lg:hidden">{word}</th><th className="max-lg:hidden">By</th></tr></thead>
            <tbody>{data.observations.map((o) => (
              <tr key={o.id}><th scope="row" className="whitespace-nowrap font-normal">{fmtDate(locale, o.date)}</th><td>{o.body}</td><td className="capitalize max-lg:hidden">{o.category}</td><td className="max-lg:hidden">{o.subject ?? ""}</td><td className="max-lg:hidden"><StaffName id={o.staffId} name={o.staff} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
