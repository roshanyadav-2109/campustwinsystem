import Link from "@/components/ui/hover-link";
import { getDashT } from "@/i18n/server";
import { Card, Track, fmtNum, fmtPct } from "@/components/attendance/parts";

type Overview = Awaited<ReturnType<typeof import("@/lib/data/attendance").getAttendanceOverview>>;

// School-wide + class-wise attendance. When `hrefForSection` is provided
// (principal), each section becomes a link to the per-student detail.
export async function AttendanceOverview({ overview, label, hrefForSection, selectedSection }: {
  overview: Overview;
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
      {/* one figure, one track */}
      <section className="ct-card flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
        <div className="min-w-0 flex-[2] p-5">
          <div className="ct-meta">{t("x.schoolWide")} · {label}</div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className={`ct-fig text-[34px]${s.pct ? "" : " is-zero"}`}>{s.pct != null ? fmtPct(s.pct) : "—"}</span>
            <span className="ct-meta">{fmtNum(s.present)} of {fmtNum(s.total)} {t("x.attended")}</span>
          </div>
          <Track pct={s.pct ?? 0} className="mt-4" />
        </div>
        <div className="min-w-0 flex-1 p-5">
          <div className="ct-meta">Classes</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`ct-fig text-[24px]${overview.classes.length ? "" : " is-zero"}`}>{overview.classes.length}</span>
            <span className="ct-meta">{sections} sections</span>
          </div>
          <div className="mt-3">
            {low > 0 ? <span className="ct-needs">{low} below 75%</span> : <span className="ct-meta">{overview.classes.length ? "None below 75%" : "—"}</span>}
          </div>
        </div>
      </section>

      <Card icon="classes" title={t("x.attendanceOverview")}
        right={hrefForSection && overview.classes.length ? <span className="ct-meta">{t("x.tapClassForDetail")}</span> : undefined}>
        {overview.classes.length ? (
          <table className="ct-table mt-2">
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
                            <span className={`ml-1.5 tabular-nums ${sec.pct == null ? "text-[var(--ct-faint)]" : sec.pct < 75 ? "text-[var(--ct-warn)]" : "text-[var(--ct-muted)]"}`}>
                              {sec.pct != null ? fmtPct(sec.pct) : "—"}
                            </span>
                          </>
                        );
                        return hrefForSection ? (
                          <Link prefetch={false} key={sec.id} href={hrefForSection(sec.id)} aria-current={selectedSection === sec.id ? "page" : undefined}
                            className="ct-row-link -mx-1.5 px-1.5 py-0.5 text-[13px]">{body}</Link>
                        ) : (
                          <span key={sec.id} className="text-[13px]">{body}</span>
                        );
                      })}
                    </span>
                  </td>
                  <td><Track pct={c.pct ?? 0} /></td>
                  <td className="text-right font-semibold tabular-nums">
                    {c.pct != null ? <span className="inline-flex items-center justify-end gap-1.5">{c.pct < 75 && <span className="ct-needs" aria-label="below 75%" />}{fmtPct(c.pct)}</span>
                      : <span className="text-[var(--ct-faint)]">—</span>}
                  </td>
                  <td className="!pr-0 text-right ct-meta tabular-nums">{fmtNum(c.present)} of {fmtNum(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="py-10 text-center">
            <div className="text-[15px] font-semibold">No attendance saved for {label}</div>
            <div className="ct-meta mt-1">Pick another date above, or ask class teachers to mark today.</div>
          </div>
        )}
      </Card>
    </div>
  );
}
