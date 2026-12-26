import { getDashT } from "@/i18n/server";
import { AreaTrend, BarList } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { Records, type RecordRow } from "@/components/student/record-list";
import { Body, Figures, Row, Tile, num, pct } from "@/components/lead/parts";
import { dayLabel, type AttDay } from "@/lib/data/charts";

type Overview = Awaited<ReturnType<typeof import("@/lib/data/attendance").getAttendanceOverview>>;
const NEED = 75;

// Attendance for the head and the office: the chosen day or month in figures, the last 30 days, the classes, then every section.
// When `hrefForSection` is given (principal, management) a section opens its students.
export async function AttendanceOverview({ overview, label, period, hrefForSection, trend }: {
  overview: Overview;
  label: string;
  period: "day" | "month";
  hrefForSection?: (id: number) => string;
  /** the last 30 days that have attendance */
  trend?: AttDay[];
}) {
  const { t } = await getDashT();
  const s = overview.school, marked = overview.classes.filter((c) => c.pct != null);
  const low = marked.filter((c) => Number(c.pct) < NEED).length;
  const sections = overview.classes.flatMap((c) => c.sections.map((x) => ({ ...x, cls: c })));
  const open = sections.filter((x) => x.pct == null).length;
  const rows = sections.map((x): RecordRow => {
    const bad = x.pct != null && x.pct < NEED;
    return {
      id: x.id, name: `${x.cls.name}-${x.name}`, group: String(x.cls.id), href: hrefForSection?.(x.id),
      tags: { cls: String(x.cls.id), state: x.pct == null ? "open" : bad ? "low" : "fine" },
      cells: [x.cls.name, x.name,
        x.pct == null ? "Not marked" : <span key="p" className="inline-flex items-center gap-3"><Bar pct={x.pct} mark={NEED} bad={bad} width={150} label={`${pct(x.pct)}, ${NEED}% needed`} /><b className={`tabular-nums ${bad ? "text-[var(--k-alert)]" : ""}`}>{pct(x.pct)}</b></span>,
        pct(x.cls.pct) ?? "", x.cls.total ? `${num(x.cls.present)}/${num(x.cls.total)}` : ""],
    };
  });
  return (
    <>
      <Figures items={[
        s.pct != null && { title: t("attendance.title"), value: pct(s.pct), bad: s.pct < NEED, graph: <Bar pct={s.pct} mark={NEED} bad={s.pct < NEED} label={`${pct(s.pct)} attended, ${NEED}% needed`} /> },
        period === "day" && s.total > 0 && { title: "Students present", value: num(s.present), word: `/${num(s.total)}` },
        marked.length > 0 && { title: `Classes below ${NEED}%`, value: num(low), bad: low > 0, word: `/${num(marked.length)}` },
        { title: "Sections not marked", value: num(open), bad: period === "day" && open > 0, word: `/${num(sections.length)}` },
      ]} />
      {(!!trend?.length || marked.length > 0) && <Body><Row>
        {!!trend?.length && <Tile title="Last 30 days" size={marked.length ? "c7" : ""}>
          <AreaTrend label="Present each day" format={(n) => `${Math.round(n)}%`} cap={100} limit={NEED} height={Math.max(220, Math.min(420, marked.length * 30 - 30))}
            points={trend.map((d) => ({ label: dayLabel(d.date), value: d.pct, tip: `${dayLabel(d.date)} ${pct(d.pct)} (${num(d.present)}/${num(d.total)})` }))} />
        </Tile>}
        {marked.length > 0 && <Tile title="By class" size={trend?.length ? "c5" : ""}>
          <BarList label={`Attendance by class, ${label}`} max={100} format={(n) => `${Math.round(n * 10) / 10}%`}
            items={marked.map((c) => ({ key: String(c.id), label: c.name, value: Number(c.pct) }))} />
        </Tile>}
      </Row></Body>}
      <Records art="no-students" label={`${t("attendance.title")}, ${label}`} size={60} none="No sections yet"
        columns={[{ label: t("common.class"), width: "18%" }, { label: "Section", width: "14%" }, { label: "Attendance", width: "30%" }, { label: "Whole class", wide: true }, { label: "Attended in the class", wide: true }]}
        filters={[
          { key: "cls", label: t("common.class"), options: [{ value: "", label: "Every class" }, ...overview.classes.map((c) => ({ value: String(c.id), label: c.name }))] },
          { key: "state", label: "Show", options: [{ value: "", label: "Every section" }, { value: "low", label: `Below ${NEED}%` }, { value: "open", label: "Not marked" }] },
        ]} rows={rows} />
    </>
  );
}
