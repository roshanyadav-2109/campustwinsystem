import Link from "@/components/ui/hover-link";
import { getDashT } from "@/i18n/server";
import { AreaTrend, BarList, CAT, Card, Chip, Empty, Gauge, Metric, Track, fmtNum, fmtPct } from "@/ui/parts";
import { dayLabel, type AttDay } from "@/lib/data/charts";

type Overview = Awaited<ReturnType<typeof import("@/lib/data/attendance").getAttendanceOverview>>;

// School-wide + class-wise attendance. When `hrefForSection` is provided
// (principal), each section becomes a link to the per-student detail.
export async function AttendanceOverview({ overview, label, hrefForSection, selectedSection, trend }: {
  overview: Overview;
  /** the last 30 days that have attendance, for the trend chart */
  trend?: AttDay[];
  label: string;
  hrefForSection?: (id: number) => string;
  selectedSection?: number | null;
}) {
  const { t } = await getDashT();
  const s = overview.school;
  const low = overview.classes.filter((c) => c.pct != null && c.pct < 75).length;
  const sections = overview.classes.reduce((n, c) => n + c.sections.length, 0);

  return (
    <div className="flex flex-col gap-4">
      {/* one row of figures */}
      <Card title="Summary" meta={label}>
        <div className="ct-metrics is-even gap-y-4">
          <Metric label={t("x.schoolWide")} size={32} value={s.pct != null ? fmtPct(s.pct) : "—"} zero={!s.pct}
            kind={!s.pct ? "neutral" : s.pct >= 90 ? "in" : s.pct < 75 ? "bad" : "neutral"}
            mark={<Gauge pct={s.pct ?? 0} size={56} label={`${s.pct ?? 0}% attended`} />}
            note={<span className="inline-flex items-center gap-2">{fmtNum(s.present)}/{fmtNum(s.total)}
              {s.pct != null && s.pct > 0 && (s.pct >= 90 ? <Chip tone="ok">Good</Chip> : s.pct < 75 ? <Chip tone="bad">Low</Chip> : <Chip>Fair</Chip>)}</span>} />
          <Metric label="Classes" value={fmtNum(overview.classes.length)} zero={!overview.classes.length} note={`${fmtNum(sections)} sections`} />
          <Metric label="Classes below 75%" value={fmtNum(low)} zero={!low} kind={low ? "bad" : "neutral"} />
        </div>
      </Card>

      {/* the period as pictures: 30-day trend beside the class ranking for the chosen day or month */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="flex min-w-0 lg:col-span-8">
          <Card icon="attendance" title="Attendance trend" meta={trend?.length ? `Present each day, last ${trend.length} days marked` : undefined} className="w-full">
            <AreaTrend label="Present each day" format={(n) => `${Math.round(n)}%`} cap={100} height={180} empty="No attendance marked yet"
              points={(trend ?? []).map((d) => ({ label: dayLabel(d.date), value: d.pct, tip: `${dayLabel(d.date)} ${fmtPct(d.pct)} (${fmtNum(d.present)}/${fmtNum(d.total)})` }))} />
          </Card>
        </div>
        <div className="flex min-w-0 lg:col-span-4">
          <Card icon="classes" title="By class" meta={label} className="w-full">
            <BarList label={`Attendance by class, ${label}`} max={100} empty="Nothing marked"
              items={overview.classes.filter((c) => c.pct != null).map((c) => ({
                key: String(c.id), label: c.name, value: c.pct ?? 0, text: fmtPct(c.pct ?? 0),
                color: (c.pct ?? 0) < 75 ? "var(--ct-bad)" : CAT[0], note: `${c.name}: ${fmtNum(c.present)}/${fmtNum(c.total)}`,
              }))} />
          </Card>
        </div>
      </div>

      <Card icon="classes" title={t("x.attendanceOverview")}>
        {overview.classes.length ? (
          <div className="overflow-x-auto"><table className="ct-table min-w-[560px]">
            <thead>
              <tr>
                <th className="w-28">{t("common.class")}</th>
                <th>Sections</th>
                <th className="w-40"><span className="sr-only">{t("attendance.percent")}</span></th>
                <th className="w-16 text-right">%</th>
                <th className="w-28 !pr-0 text-right">{t("x.attended")}</th>
              </tr>
            </thead>
            <tbody>
              {overview.classes.map((c) => (
                <tr key={c.id}>
                  <td className="font-semibold">{c.name}</td>
                  <td>
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      {c.sections.map((sec) => {
                        const body = (
                          <>
                            <span className="font-medium">{c.name}-{sec.name}</span>
                            <span className={`ml-1.5 tabular-nums ${sec.pct == null ? "text-[var(--ct-faint)]" : sec.pct < 75 ? "text-[var(--ct-bad)]" : "text-[var(--ct-muted)]"}`}>
                              {sec.pct != null ? fmtPct(sec.pct) : "—"}
                            </span>
                          </>
                        );
                        return hrefForSection ? (
                          <Link prefetch={false} key={sec.id} href={hrefForSection(sec.id)} aria-current={selectedSection === sec.id ? "page" : undefined}
                            className="ct-row-link -mx-1.5 px-1.5 py-0.5 text-[14px]">{body}</Link>
                        ) : (
                          <span key={sec.id} className="text-[14px]">{body}</span>
                        );
                      })}
                    </span>
                  </td>
                  <td><Track pct={c.pct ?? 0} /></td>
                  <td className="text-right font-semibold tabular-nums">
                    {c.pct != null ? <span className={`inline-flex items-center justify-end gap-1.5 ${c.pct < 75 ? "text-[var(--ct-bad)]" : c.pct >= 90 ? "text-[var(--ct-ok)]" : ""}`}>{fmtPct(c.pct)}</span>
                      : <span className="text-[var(--ct-faint)]">—</span>}
                  </td>
                  <td className="!pr-0 text-right ct-meta tabular-nums">{fmtNum(c.present)}/{fmtNum(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : (
          <Empty icon="attendance" title="Nothing marked" line={label} className="py-10" />
        )}
      </Card>
    </div>
  );
}
