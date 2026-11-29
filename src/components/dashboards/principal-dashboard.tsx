import { Suspense } from "react";
import { StudentsIcon, AttendanceIcon, AnnounceIcon } from "@/components/icons";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { TodoPanel } from "@/components/dashboards/todo-panel";
import { fmtPercent } from "@/i18n/format";
import { getSchoolOverview } from "@/lib/data/dashboard";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { KVBarChart } from "@/components/charts";
import { DashHeader, StatCard, AnnouncementsPanel, EventsPanel, FleetStrip, ActionButtons } from "@/components/dashboards/parts";

// School-wide overview for the principal. The school-wide numbers read the whole year's marks and attendance,
// so they stream in on their own and the rest of the page does not wait for them.
export async function PrincipalDashboard({ session }: { session: Session }) {
  const { t } = await getT();
  return (
    <div>
      <DashHeader name={session.fullName} />
      <ActionButtons actions={[
        { href: "/dashboard/progress", label: t("dashboard.ctaNeedHelp"), icon: StudentsIcon },
        { href: "/dashboard/attendance", label: t("dashboard.ctaAttendanceToday"), icon: AttendanceIcon },
        { href: "/dashboard/announcements", label: t("dashboard.ctaPostNotice"), icon: AnnounceIcon },
      ]} />
      <TodoPanel session={session} />
      <Suspense fallback={<div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-md border border-hair bg-surface" />)}</div>}>
        <SchoolNumbers />
      </Suspense>
      <FleetStrip />
      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

async function SchoolNumbers() {
  const { t, locale } = await getT();
  const year = await getCurrentYear();
  const ov = year ? await getSchoolOverview(year.id) : null;
  const classBars = (ov?.classes ?? []).filter((c) => c.avg != null).map((c) => ({ name: c.name, avg: c.avg as number }));
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("common.students")} value={ov?.students ?? "—"} tone="gold" href="/dashboard/students" />
        <StatCard label={`${t("progress.overall")} ${t("progress.average")}`} value={fmtPercent(locale, ov?.avg ?? null, 1)} href="/dashboard/progress" />
        <StatCard label={t("attendance.percent")} value={ov?.attendancePct != null ? `${ov.attendancePct}%` : "—"} tone={ov && ov.attendancePct != null && ov.attendancePct < 75 ? "down" : "up"} href="/dashboard/attendance" />
        <StatCard label={t("progress.slippage")} value={ov?.slippage ?? 0} tone={ov && ov.slippage > 0 ? "watch" : "up"} sub={t("progress.needsSupport")} href="/dashboard/progress" />
      </div>
      {classBars.length > 0 && (
        <Card className="mb-6">
          <CardHeader eyebrow={t("progress.classCompare")} title={t("progress.average")} />
          <CardBody className="pt-2"><KVBarChart data={classBars} xKey="name" valueKey="avg" height={240} /></CardBody>
        </Card>
      )}
    </>
  );
}
