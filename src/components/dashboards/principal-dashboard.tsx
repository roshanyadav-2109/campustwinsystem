import { Suspense } from "react";
import { StudentsIcon, AttendanceIcon, AnnounceIcon } from "@/components/icons";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT, getDashT } from "@/i18n/server";
import { TodoPanel } from "@/components/dashboards/todo-panel";
import { MedicalCountsPanel } from "@/components/medical/medical-counts";
import { fmtPercent } from "@/i18n/format";
import { getSchoolOverview } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { KVBarChart } from "@/components/charts";
import { DashHeader, StatCard, AnnouncementsPanel, EventsPanel, ActionButtons } from "@/components/dashboards/parts";

// School-wide overview for the principal. The school-wide numbers read the whole year's marks and attendance,
// so they stream in on their own and the rest of the page does not wait for them.
export async function PrincipalDashboard({ session }: { session: Session }) {
  const { t } = await getT(session.school.edition);
  return (
    <div>
      <DashHeader name={session.fullName} />
      <ActionButtons actions={[
        { href: "/dashboard/progress", label: t("dashboard.ctaNeedHelp"), icon: StudentsIcon },
        { href: "/dashboard/attendance", label: t("dashboard.ctaAttendanceToday"), icon: AttendanceIcon },
        { href: "/dashboard/announcements#new-notice", label: t("dashboard.ctaPostNotice"), icon: AnnounceIcon },
      ]} />
      <TodoPanel session={session} />
      <Suspense fallback={<div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-md border border-hair bg-surface" />)}</div>}>
        <SchoolNumbers />
      </Suspense>
      {!session.school.higherEd && (
        <Suspense fallback={null}>
          <SchoolWatch />
        </Suspense>
      )}
      {!session.school.higherEd && <Suspense fallback={null}><MedicalCountsPanel /></Suspense>}
      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

async function SchoolNumbers() {
  const { t, locale } = await getDashT();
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

// Schools: the principal sees fee defaulters as counts only (no payment rows, 0249) and open discipline incidents.
async function SchoolWatch() {
  const supabase = await createClient();
  const [{ data: dues }, { count: openIncidents }] = await Promise.all([
    supabase.rpc("fee_defaulter_counts" as never),
    supabase.from("discipline_incident" as never).select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const rows = ((dues ?? []) as unknown as { class_name: string; students: number }[]).filter((r) => Number(r.students) > 0);
  const total = rows.reduce((a, r) => a + Number(r.students), 0);
  return (
    <div className="mb-6 grid gap-5 lg:grid-cols-[1fr_280px]">
      <Card>
        <CardHeader eyebrow="Fees" title={total ? `${total} student${total === 1 ? "" : "s"} with overdue fees` : "No overdue fees"} />
        {rows.length > 0 && (
          <CardBody className="pt-1">
            <div className="flex flex-wrap gap-2 text-[13px]">
              {rows.map((r) => <span key={r.class_name} className="rounded-sm border border-hair bg-surface px-2.5 py-1">Class {r.class_name}: <span className="font-semibold tabular">{Number(r.students)}</span></span>)}
            </div>
          </CardBody>
        )}
      </Card>
      <StatCard label="Open discipline incidents" value={openIncidents ?? 0} tone={(openIncidents ?? 0) > 0 ? "watch" : "up"} href="/dashboard/discipline" />
    </div>
  );
}
