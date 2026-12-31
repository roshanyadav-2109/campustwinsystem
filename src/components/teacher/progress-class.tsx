"use client";
// Progress of a section, a class, or one exam for a teacher: four figures, the filters, then the students who need help first.
// What stands behind it (subjects, grades, terms, sections) follows as graphs.
import { StudentName, StudentFace } from "@/ui/student-name";
import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useT } from "@/i18n/provider";
import { supportReason } from "@/components/progress/insight";
import { BlockTicks } from "@/ui/block-ticks";
import { Face, AreaTrend, BarList, Card, Columns, Empty, Filter, FilterBar, PageHead, fmtNum, fmtPct } from "@/ui/parts";
import { Change, Insight, InsightRow, OpenButton } from "@/ui/kit";
import { GoRow } from "./go-row";
import tb from "./teacher.module.css";

type Help = { student_id: number; student_name: string; section_name?: string; avg_percent: number; weak_subjects: string | null; recent_trend: number };
type Top = { student_id?: number; student_name: string; /** where the rows were read with the students */ photo?: string | null; gender?: string | null; section_name?: string; avg_percent: number };
type Bands = { band: string; n: number }[];
const one = (n: number) => fmtPct(Math.round(Number(n) * 10) / 10);

function Graphs({ subjects, bands, terms, sections, words, ticks }: { subjects: { subject: string; avg: number }[]; bands: Bands; terms: { term: string; avg: number }[]; sections: { name: string; avg: number }[]; words: { subjects: string };
  /** ticks under the sections compared: they narrow the students who need help */ ticks?: { value: string[]; onChange: (v: string[]) => void } }) {
  const tiles = [
    subjects.length > 1 && <Card key="s" title={words.subjects}><BarList label={words.subjects} max={100} items={subjects.map((s) => ({ key: s.subject, label: s.subject, value: s.avg, text: one(s.avg), color: s.avg < 40 ? "var(--k-alert)" : undefined }))} /></Card>,
    bands.some((b) => b.n) && <Card key="b" title="How many got each grade"><Columns label="Students by grade" values height={180} items={bands.map((b) => ({ key: b.band, label: b.band, value: b.n }))} /></Card>,
    terms.length > 1 && <Card key="t" title="Term by term"><AreaTrend label="Average by term" height={180} cap={100} format={(n) => `${Math.round(n)}%`} points={terms.map((x) => ({ label: x.term, value: x.avg }))} /></Card>,
    sections.length > 1 && <Card key="c" title="Sections compared"><BarList label="Average by section" max={100} items={sections.map((s) => ({ key: s.name, label: s.name, value: s.avg, text: one(s.avg), color: ticks?.value.length && !ticks.value.includes(s.name) ? "color-mix(in srgb, var(--ct-c1) 30%, white)" : undefined }))} />
      {ticks && <BlockTicks label="Sections" options={sections.map((s) => ({ key: s.name, label: s.name }))} value={ticks.value} onChange={ticks.onChange} />}</Card>,
  ].filter(Boolean);
  if (!tiles.length) return null;
  return <div className={`mt-10 grid items-start gap-4 ${tiles.length > 1 ? "lg:grid-cols-2" : ""}`}>{tiles}</div>;
}

export function ProgressClass({ subjectAverages, distribution, termTrend = [], sectionComparison, top, help, roster, subjectName, higherEd, filters }: {
  subjectAverages: { subject: string; avg: number }[]; distribution: Bands; termTrend?: { term: string; avg: number }[]; sectionComparison: { name: string; avg: number }[];
  top: Top[]; help: Help[]; roster: { id: number; name: string; roll: number | null; photo?: string | null; gender?: string | null }[]; subjectName: string | null; higherEd: boolean; filters: React.ReactNode;
}) {
  const t = useT();
  const path = usePathname(), params = useSearchParams();
  const [show, setShow] = useState(help.length ? "help" : "all");
  const [picked, setPicked] = useState<string[]>([]);
  const needing = picked.length ? help.filter((h) => picked.includes(h.section_name ?? "")) : help;
  // ticks only where there are two to four sections and the list can be told apart by them
  const tickable = sectionComparison.length > 1 && sectionComparison.length <= 4 && help.some((h) => h.section_name);
  const href = (id: number) => { const n = new URLSearchParams(params.toString()); n.set("studentId", String(id)); return `${path}?${n.toString()}`; };
  const graded = distribution.reduce((a, b) => a + b.n, 0), low = distribution.filter((b) => b.band === "E").reduce((a, b) => a + b.n, 0);
  const best = subjectAverages[0], weak = subjectAverages[subjectAverages.length - 1], mine = subjectName ? subjectAverages.find((s) => s.subject === subjectName) : undefined;
  const withSection = (show === "help" ? help : top).some((s) => s.section_name);
  const marks = subjectAverages.length > 0 || sectionComparison.length > 0;
  return (
    <div>
      <PageHead title={t("progress.title")} />
      {marks && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="Need extra help" figure={fmtNum(help.length)} bad={help.length > 0} word={`/${fmtNum(roster.length)}`} />
          {mine ? <Insight title={`${mine.subject} average`} figure={one(mine.avg)} bad={mine.avg < 40} />
            : best && <Insight title="Strongest" figure={one(best.avg)} word={best.subject} />}
          {!mine && weak && weak !== best && <Insight title="Weakest" figure={one(weak.avg)} bad={weak.avg < 40} word={weak.subject} />}
          {graded > 0 && <Insight title="Grade E" figure={fmtNum(low)} bad={low > 0} word={`/${fmtNum(graded)}`} />}
        </InsightRow>
      )}
      {filters}
      {!marks && <div className="mb-6"><Empty art="no-marks" icon="exams" title="No marks yet" /></div>}
      {roster.length > 0 && marks && (
        <FilterBar label="Students shown">
          <Filter label="Students" value={show} onChange={setShow} options={[{ value: "help", label: `Need extra help (${help.length})` }, { value: "top", label: "Top students" }, { value: "all", label: `All (${roster.length})` }]} />
        </FilterBar>
      )}
      {roster.length === 0 ? null : show === "all" || !marks ? (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th className="w-px whitespace-nowrap">Roll</th><th>Student</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{roster.map((s) => (
            <GoRow key={s.id} href={href(s.id)}><td className="tabular-nums">{s.roll ?? ""}</td><th scope="row" className="font-normal"><span className="flex items-center gap-3"><Face name={s.name} photo={s.photo} gender={s.gender} size={28} />{s.name}</span></th><td className="kc-go"><OpenButton label={`Open ${s.name}`} href={href(s.id)} /></td></GoRow>
          ))}</tbody>
        </table>
      ) : (show === "help" ? needing : top).length === 0 ? <Empty art="no-marks" title={show === "help" ? "Nobody needs extra help" : "No marks yet"} /> : show === "help" ? (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th>{withSection && <th className="max-lg:hidden">Section</th>}<th>Average</th><th className="max-lg:hidden">Recent change</th><th className="max-lg:hidden">Why</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{needing.map((s) => {
            const move = Math.round(Number(s.recent_trend));
            return (
              <GoRow key={s.student_id} href={href(s.student_id)}>
                <th scope="row" className="font-normal"><StudentName id={s.student_id} name={s.student_name}>{s.student_name}{move ? <span className="block lg:hidden"><Change by={`${Math.abs(move)} points`} up={move > 0} /></span> : null}</StudentName></th>
                {withSection && <td className="max-lg:hidden">{s.section_name}</td>}
                <td className="font-semibold tabular-nums">{one(s.avg_percent)}</td><td className="max-lg:hidden">{move ? <Change by={String(Math.abs(move))} up={move > 0} /> : ""}</td>
                <td className="max-lg:hidden">{supportReason(t, s)}</td><td className="kc-go"><OpenButton label={`Open ${s.student_name}`} href={href(s.student_id)} /></td>
              </GoRow>
            );
          })}</tbody>
        </table>
      ) : <TopTable rows={top} href={href} />}
      <Graphs subjects={subjectAverages} bands={distribution} terms={termTrend} sections={sectionComparison} words={{ subjects: higherEd ? "Average by course" : "Average by subject" }}
        ticks={tickable ? { value: picked, onChange: setPicked } : undefined} />
    </div>
  );
}

function TopTable({ rows, href }: { rows: Top[]; href?: (id: number) => string }) {
  const section = rows.some((s) => s.section_name), open = !!href && rows.every((s) => s.student_id != null);
  return (
    <table className={`w-full text-left ${tb.table}`}>
      <thead><tr><th className="w-px whitespace-nowrap">Rank</th><th>Student</th>{section && <th>Section</th>}<th>Average</th>{open && <th className="kc-go"><span className="sr-only">Open</span></th>}</tr></thead>
      <tbody>{rows.map((s, i) => {
        const cells = <><td className="tabular-nums">{i + 1}</td><th scope="row" className="font-normal"><span className="flex items-center gap-3">{s.photo !== undefined ? <Face name={s.student_name} photo={s.photo} gender={s.gender} size={28} /> : <StudentFace id={s.student_id} name={s.student_name} />}{s.student_name}</span></th>{section && <td>{s.section_name}</td>}<td className="font-semibold tabular-nums">{one(s.avg_percent)}</td></>;
        return open ? <GoRow key={i} href={href!(s.student_id!)}>{cells}<td className="kc-go"><OpenButton label={`Open ${s.student_name}`} href={href!(s.student_id!)} /></td></GoRow> : <tr key={i}>{cells}</tr>;
      })}</tbody>
    </table>
  );
}

// One exam across the section or class.
export function ProgressExam({ examName, subjectName, average, count, distribution, top, sectionComparison, higherEd, filters }: {
  examName: string; subjectName: string | null; average: number | null; count: number; distribution: Bands; top: Top[]; sectionComparison: { name: string; avg: number }[]; higherEd: boolean; filters: React.ReactNode;
}) {
  const t = useT();
  const low = distribution.filter((b) => b.band === "E").reduce((a, b) => a + b.n, 0);
  return (
    <div>
      <PageHead title={t("progress.title")} />
      {count > 0 && average != null && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title={subjectName ? `${examName} ${subjectName}` : examName} figure={one(average)} bad={average < 40} word="average" />
          <Insight title="Students marked" figure={fmtNum(count)} />
          {top[0] && <Insight title="Highest" figure={one(top[0].avg_percent)} word={top[0].student_name} />}
          <Insight title="Under 33%" figure={fmtNum(low)} bad={low > 0} word={`/${fmtNum(count)}`} />
        </InsightRow>
      )}
      {filters}
      {!count ? <Empty art="no-marks" icon="exams" title="No marks yet" /> : <>
        <h2 className="ct-h2 mb-3">Top students</h2>
        <TopTable rows={top} />
        <Graphs subjects={[]} bands={distribution} terms={[]} sections={sectionComparison} words={{ subjects: higherEd ? "Average by course" : "Average by subject" }} />
      </>}
    </div>
  );
}
