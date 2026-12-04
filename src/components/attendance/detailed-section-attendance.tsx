import { getDashT } from "@/i18n/server";
import { Card, Chip, Empty, Metric, PageHead, RowBlock, Track, fmtPct } from "@/ui/parts";

type Detail = Awaited<ReturnType<typeof import("@/lib/data/attendance").getSectionAttendanceRange>>;

// Principal drill-down: per-student attendance for a section, one row block per student.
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

      <div className="flex flex-col gap-4">
        <Card title="Summary" meta={dateLabel}>
          <div className="ct-metrics is-even gap-y-4">
            {period === "day"
              ? <Metric label={t("attendance.present")} size={32} value={marked.length ? `${present}/${students.length}` : "Not marked"} zero={!present} />
              : <Metric label={t("attendance.percent")} size={32} value={pct != null ? fmtPct(pct) : "—"} zero={!pct} note={`${present}/${total} days`} />}
            {marked.length > 0 && (
              <div className="min-w-0 flex-[2]">
                <div className="ct-mlabel">{period === "day" ? sectionLabel : t("attendance.percent")}</div>
                <Track pct={pct ?? 0} className="mt-4" />
              </div>
            )}
            {period === "day"
              ? <Metric label={t("attendance.absent")} value={String(total - present)} zero={!(total - present)} kind={total - present ? "bad" : "neutral"} />
              : <Metric label="Below 75%" value={String(low)} zero={!low} kind={low ? "bad" : "neutral"} />}
          </div>
        </Card>

        <Card title={t("common.students")} count={students.length || undefined} flush>
          {students.length === 0 ? (
            <Empty icon="students" title="No students" line={sectionLabel} className="py-10" />
          ) : (
            students.map((st) => (
              <RowBlock key={st.id} name={st.name} lead={st.roll ?? "–"}
                chips={period === "month" && st.pct != null && st.pct < 75 ? <Chip tone="bad">Below 75%</Chip> : undefined}
                aside={period === "day" ? (
                  st.total > 0
                    ? (st.present > 0 ? <Chip tone="ok">{t("attendance.present")}</Chip> : <Chip>{t("attendance.absent")}</Chip>)
                    : <span className="text-[var(--ct-faint)]">—</span>
                ) : st.total > 0 ? (
                  <>
                    <Track pct={st.pct ?? 0} className="hidden w-24 sm:block" />
                    <span className="ct-meta">{st.present}/{st.total}</span>
                    <span className="w-14">{st.pct != null ? fmtPct(st.pct) : "—"}</span>
                  </>
                ) : <span className="text-[var(--ct-faint)]">—</span>} />
            ))
          )}
        </Card>
      </div>
    </div>
  );
}
