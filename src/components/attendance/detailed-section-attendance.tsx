import { getDashT } from "@/i18n/server";
import { PageHead, Track, fmtPct } from "@/components/attendance/parts";

type Detail = Awaited<ReturnType<typeof import("@/lib/data/attendance").getSectionAttendanceRange>>;

// Principal drill-down: per-student attendance for a section, as a register.
// Day mode shows present/absent; month mode shows the attendance % over the range.
export async function DetailedSectionAttendance({ students, period, sectionLabel, dateLabel, backHref }: {
  students: Detail;
  period: "day" | "month";
  sectionLabel: string;
  dateLabel: string;
  backHref: string;
}) {
  const { t } = await getDashT();
  const marked = students.filter((s) => s.total > 0);
  const present = period === "day" ? marked.filter((s) => s.present > 0).length : marked.reduce((n, s) => n + s.present, 0);
  const total = period === "day" ? marked.length : marked.reduce((n, s) => n + s.total, 0);
  const pct = total ? Math.round((present / total) * 1000) / 10 : null;
  const low = period === "month" ? marked.filter((s) => s.pct != null && s.pct < 75).length : 0;

  return (
    <div className="mx-auto max-w-[1240px]">
      <PageHead title={`${t("common.class")} ${sectionLabel}`} sub={dateLabel} back={{ href: backHref, label: t("x.attendanceOverview") }} />

      <section className="ct-card flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
        <div className="min-w-0 flex-[2] p-5">
          <div className="ct-meta">{period === "day" ? t("attendance.present") : t("attendance.percent")}</div>
          <div className="mt-2 flex items-baseline gap-3">
            {period === "day"
              ? <span className={`ct-fig text-[34px]${present ? "" : " is-zero"}`}>{present}</span>
              : <span className={`ct-fig text-[34px]${pct ? "" : " is-zero"}`}>{pct != null ? fmtPct(pct) : "—"}</span>}
            <span className="ct-meta">{period === "day" ? `of ${students.length} students` : `${present} of ${total} days attended`}</span>
          </div>
          <Track pct={pct ?? 0} className="mt-4" />
        </div>
        <div className="min-w-0 flex-1 p-5">
          <div className="ct-meta">{period === "day" ? t("attendance.absent") : "Below 75%"}</div>
          <div className="mt-2">
            {period === "day"
              ? <span className={`ct-fig text-[24px]${total - present ? "" : " is-zero"}`}>{total - present}</span>
              : <span className={`ct-fig text-[24px]${low ? "" : " is-zero"}`}>{low}</span>}
          </div>
          {!marked.length && <div className="ct-meta mt-3">Not marked</div>}
        </div>
      </section>

      <section className="ct-card mt-4 overflow-x-auto px-5 pb-2 pt-1">
        {students.length === 0 ? (
          <div className="py-10 text-center">
            <div className="text-[15px] font-semibold">No students in {sectionLabel}</div>
            <div className="ct-meta mt-1">Go back and pick another section.</div>
          </div>
        ) : (
          <table className="ct-table min-w-[480px]">
            <thead>
              <tr>
                <th className="w-14">Roll</th>
                <th>{t("common.student")}</th>
                {period === "month" && <th className="w-40"><span className="sr-only">{t("attendance.percent")}</span></th>}
                <th className="w-44 !pr-0 text-right">{period === "month" ? t("attendance.percent") : t("attendance.title")}</th>
              </tr>
            </thead>
            <tbody>
              {students.map((st) => (
                <tr key={st.id}>
                  <td className="ct-code">{st.roll ?? "–"}</td>
                  <td className="font-medium">{st.name}</td>
                  {period === "month" && <td>{st.total > 0 ? <Track pct={st.pct ?? 0} /> : null}</td>}
                  <td className="!pr-0 text-right">
                    {period === "day" ? (
                      st.total > 0
                        ? <span className={`ct-status ${st.present > 0 ? "ct-ok" : "text-[var(--ct-text)]"}`}>{st.present > 0 ? t("attendance.present") : t("attendance.absent")}</span>
                        : <span className="text-[var(--ct-faint)]">—</span>
                    ) : st.total > 0 ? (
                      <span className="inline-flex items-center gap-2 tabular-nums">
                        {st.pct != null && st.pct < 75 && <span className="ct-needs" aria-label="below 75%" />}
                        <span className="ct-meta">{st.present} of {st.total}</span>
                        <span className="w-12 font-semibold">{st.pct != null ? fmtPct(st.pct) : "—"}</span>
                      </span>
                    ) : <span className="text-[var(--ct-faint)]">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
