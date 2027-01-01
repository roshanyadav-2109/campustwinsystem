"use client";
// My marks (and a child's, for the parent): where the student stands, one graph of the exams, and each subject by exam. A subject
// opens in the side panel. The year is the page's one filter; with all years each year has its own table, the newest first.
import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import { intlTag } from "@/i18n";
import { fmtPercent } from "@/i18n/format";
import { PageHeader } from "@/components/ui/page-header";
import { AreaTrend, BarList, Card, Filter, FilterBar } from "@/ui/parts";
import { Change, FactsRow, FactsTable, SidePanel } from "@/ui/kit";
import { BlockTicks } from "@/ui/block-ticks";
import { SubjectMark } from "@/phone/subject";
import { Records } from "@/components/student/records";
import { StaffName } from "@/ui/student-name";

type Progress = Awaited<ReturnType<typeof import("@/lib/data/analytics").getStudentProgress>>;
type Standing = Awaited<ReturnType<typeof import("@/lib/data/analytics").getStudentStanding>>;
type Mark = Progress["marks"][number];
type Row = { key: string; code: string; name: string; at: Map<string, Mark>; last: Mark };
type Note = Progress["observations"][number];
const LOW = 33;
const one = (n: number) => Math.round(n * 10) / 10;

/** the marks of one year as a table: its exams in the order they were held, and a row for each subject */
function yearTable(marks: Mark[]) {
  const key = (m: Mark) => `${m.exam}|${m.term ?? ""}`;
  const exams = [...new Map(marks.map((m) => [key(m), m])).values()];
  const heads = exams.map((m) => ({ key: key(m), on: m.on, head: exams.filter((x) => x.exam === m.exam).length > 1 && m.term != null ? `${m.exam}, term ${m.term}` : m.exam }));
  const rows = new Map<string, Row>();
  for (const m of marks) {
    const r = rows.get(m.code) ?? { key: `${m.yearId}-${m.code}`, code: m.code, name: m.subject, at: new Map(), last: m };
    r.at.set(key(m), m); r.last = m;
    rows.set(m.code, r);
  }
  return { id: marks[0].yearId, name: marks[0].yearName, heads, rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

const Figure = ({ n }: { n: number }) => <span className={n < LOW ? "font-semibold text-down" : undefined}>{n}%</span>;
/** against the exam before it: a point or more is a change */
function Step({ m }: { m: Mark }) {
  if (m.delta == null || m.prev == null) return null;
  const by = one(Number(m.delta));
  return Math.abs(by) >= 1 ? <Change by={String(Math.abs(by))} up={by > 0} /> : <>Same</>;
}

export function StudentMarks({ title, data, standing, year, years, family, studentId }: {
  title: string; data: Progress; standing: Standing;
  /** The year asked for, or none for all of them. The address keeps it. */
  year: string; years: { value: string; label: string; current: boolean }[];
  family: { id: number; name: string }[]; studentId: number;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const pct = (n: number | null | undefined) => (n == null ? null : fmtPercent(locale, n, 1));
  const date = (iso: string) => new Intl.DateTimeFormat(intlTag[locale], { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso.length <= 10 ? `${iso}T00:00:00+05:30` : iso));
  const now = years.find((y) => y.current);
  const all = year === "lifetime";
  const child = family.length > 1 ? `&child=${studentId}` : "";

  const tables = [...new Set(data.marks.map((m) => m.yearId))].sort((a, b) => b - a).map((id) => yearTable(data.marks.filter((m) => m.yearId === id)));
  // two to four subjects are ticked under the graph (and narrow the tables); more are chosen from the list beside its title
  const few = data.seriesSubjects.length > 1 && data.seriesSubjects.length <= 4;
  const wanted = (code: string) => (few ? !ticked.length || ticked.includes(code) : !subject || code === subject);
  const listed = (code: string) => !few || wanted(code);
  // each exam as one point: the chosen subject, or the mean of the subjects marked in it
  const points = [...tables].reverse().flatMap((y) => y.heads.flatMap((h) => {
    const got = y.rows.filter((r) => wanted(r.code)).flatMap((r) => r.at.get(h.key)?.percent ?? []);
    return got.length ? [{ key: `${y.id}-${h.key}`, label: tables.length > 1 ? `${h.head} ${y.name}` : h.head, value: one(got.reduce((a, b) => a + b, 0) / got.length) }] : [];
  }));
  const drawn = tables.reduce((n, y) => n + y.heads.length, 0) > 1;

  const rank = (r: number | null | undefined, of: number | null | undefined) => (r && of ? `${r}/${of}` : null);
  const inSection = rank(standing?.sectionRank, standing?.sectionSize), inClass = rank(standing?.classRank, standing?.classSize);
  const when = all && now ? ` in ${now.label}` : ""; // the rank is always of one year
  const facts: [string, React.ReactNode][] = [
    [t("progress.sectionStanding") + when, inSection], [t("progress.sectionAvg"), inSection && pct(standing?.sectionAvg)],
    [t("progress.classStanding") + when, inClass], [t("progress.classAvg"), inClass && pct(standing?.classAvg)],
  ];
  const byYear: [string, React.ReactNode][] = data.yearOnYear.length > 1 ? [...data.yearOnYear].reverse().map((y) => [`${t("progress.average")} ${y.year}`, pct(y.avg)]) : [];
  const beside = [...facts, ...byYear].some(([, v]) => v);

  const shown = tables.flatMap((y) => y.rows.map((r) => ({ y, r }))).find((x) => x.r.key === open);
  const press = (key: string) => setOpen((o) => (o === key ? null : key));

  return (
    <div>
      <PageHeader title={title} />
      <FilterBar>
        {family.length > 1 && <Filter label="Student" items={family.map((k) => ({ href: `/dashboard/progress?child=${k.id}`, label: k.name, active: k.id === studentId }))} />}
        <Filter label="Year" changed={year !== (now?.value ?? "lifetime")} items={[{ value: "lifetime", label: t("progress.lifetime") }, ...years].map((y) => ({ href: `/dashboard/progress?session=${y.value}${child}`, label: y.label, active: y.value === year }))} />
      </FilterBar>

      {!data.hasData ? <p>{all ? "No marks yet" : `No marks yet in ${years.find((y) => y.value === year)?.label ?? "this year"}`}</p> : <>
        {drawn ? (
          <div className="@container mb-9"><div className={`grid gap-4 ${beside ? "@[780px]:grid-cols-[minmax(0,380px)_minmax(0,1fr)]" : ""}`}>
            <Card title={t("progress.average")} className="ph-sum">
              <p className="text-[28px] font-[620] leading-[34px] tracking-[-0.02em] tabular">{pct(data.currentAvg)}</p>
              {beside && <div className="mt-4"><FactsTable facts={[...facts, ...byYear]} /></div>}
            </Card>
            <Card title="Exam by exam" right={!few && data.seriesSubjects.length > 1 && <Filter label={t("common.subject")} value={subject} changed={!!subject} onChange={setSubject} options={[{ value: "", label: "All together" }, ...data.seriesSubjects.map((s) => ({ value: s.code, label: s.name }))]} />}>
              {/* a few exams of one year: each with its whole name. Many: a line, where the name shows on the point */}
              {points.length <= 8 && tables.length === 1
                ? <BarList label="Marks in each exam" max={100} items={points.map((p) => ({ ...p, text: `${p.value}%` }))} />
                : <AreaTrend label="Marks in each exam" height={210} cap={100} format={(n) => `${one(n)}%`} points={points} />}
              {few && <BlockTicks label={t("common.subject")} options={data.seriesSubjects.map((s) => ({ key: s.code, label: s.name }))} value={ticked} onChange={setTicked} />}
            </Card>
          </div></div>
        ) : <FactsRow facts={[[t("progress.average"), pct(data.currentAvg)], ...facts]} />}

        {/* a phone: the list needs its name, or it hangs under the graph */}
        {tables.length === 1 && <h2 className="ct-h2 mb-2 lg:hidden">Subjects</h2>}
        {tables.map((y) => (
          <Records key={y.id} title={tables.length > 1 ? y.name : t("report.marks")} named={tables.length > 1} rows={y.rows.filter((r) => listed(r.code))} rowKey={(r) => r.key} name={(r) => r.name} none="" page={30} open={open} onOpen={press}
            phone={(r) => { const by = r.last.delta == null || r.last.prev == null ? 0 : one(Number(r.last.delta)); return { title: r.name, pic: <SubjectMark name={r.name} />, mark: { text: `${r.last.percent}%`, tone: r.last.percent < LOW ? "bad" : "good" },
              chips: [r.last.band && { text: `Grade ${r.last.band}` }, Math.abs(by) >= 1 && { text: `${by > 0 ? "Up" : "Down"} ${Math.abs(by)}`, tone: by > 0 ? "good" : "bad" }] }; }}
            cols={[
              { head: t("common.subject"), cell: (r) => r.name, lead: true },
              ...y.heads.map((h) => ({ head: h.head, align: "c" as const, cell: (r: Row) => { const m = r.at.get(h.key); return m ? <Figure n={m.percent} /> : ""; } })),
              { head: t("progress.delta"), cell: (r) => <Step m={r.last} />, align: "c", width: "9%" },
              { head: t("progress.band"), cell: (r) => r.last.band, align: "c", width: "8%" },
            ]} />
        ))}

        {data.observations.length > 0 && (
          <Records<Note> title="Notes from teachers" named rows={data.observations} rowKey={(o) => `o${o.id}`} name={(o) => date(o.date)} none=""
            cols={[
              { head: "Note", cell: (o) => o.body, lead: true },
              { head: "About", cell: (o) => <span className="capitalize">{o.category}</span>, width: "12%" },
              { head: t("common.subject"), cell: (o) => o.subject, width: "15%" },
              { head: "Teacher", cell: (o) => (o.staff === "—" ? "" : <StaffName id={o.staffId} name={o.staff} />), width: "17%" },
              { head: "Date", cell: (o) => date(o.date), width: "12%" },
            ]} />
        )}
      </>}

      <SidePanel open={!!shown} title={shown?.r.name ?? ""} onClose={() => setOpen(null)}>
        {shown && <>
          <FactsTable facts={[["Year", shown.y.name], ["Latest", <Figure key="l" n={shown.r.last.percent} />], [t("progress.band"), shown.r.last.band], [t("progress.delta"), shown.r.last.prev != null && shown.r.last.delta != null && <Step m={shown.r.last} />], ["Exam before", shown.r.last.prev != null && <Figure key="p" n={Number(shown.r.last.prev)} />]]} />
          <table className="kc-table mt-6 w-full text-left">
            <thead><tr><th scope="col">Exam</th><th scope="col">Date</th><th scope="col" className="text-center">{t("report.marks")}</th><th scope="col" className="text-center">{t("progress.band")}</th></tr></thead>
            <tbody>{shown.y.heads.flatMap((h) => { const m = shown.r.at.get(h.key); return m ? [<tr key={h.key}><td>{h.head}</td><td className="whitespace-nowrap">{m.on ? date(m.on) : ""}</td><td className="text-center tabular"><Figure n={m.percent} /></td><td className="text-center">{m.band}</td></tr>] : []; })}</tbody>
          </table>
        </>}
      </SidePanel>
    </div>
  );
}
