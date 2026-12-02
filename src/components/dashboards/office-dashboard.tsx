import { Suspense } from "react";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { TodoPanel } from "@/components/dashboards/todo-panel";
import { getOfficeStats } from "@/lib/data/dashboard";
import { StatCard, DashHeader, AnnouncementsPanel, EventsPanel, FleetStrip, ActionButtons } from "@/components/dashboards/parts";
import { AnnounceIcon, AllotmentIcon, FeesIcon, AdmissionsIcon, StudentsIcon } from "@/components/icons";

type OfficeDay = { collected_today: number; receipts_today: number; enquiries: Record<string, number>; follow_ups_due: number;
  certificates_month: number; visitors_today: number; visitors_inside: number; id_cards_to_print: number };
const inr = (n: number) => `₹${Math.round(Number(n)).toLocaleString("en-IN")}`;

// The office: fees, admissions, records, front desk. At schools the day's money and front desk come first;
// marks are entered by teachers and released by the principal, so the office has no marks button there.
// lead: parts shown right under the greeting (a college position's panels)
export async function OfficeDashboard({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();
  const s = year ? await getOfficeStats(year.id) : null;

  return (
    <div>
      <DashHeader name={session.fullName} />
      {lead}
      {/* a college office keeps records, admissions and certificates; marks belong to the exam section */}
      <ActionButtons actions={higherEd ? [
        { href: "/dashboard/students", label: "Student records", icon: StudentsIcon },
        { href: "/dashboard/admissions", label: "Admission enquiries", icon: AdmissionsIcon },
        { href: "/dashboard/announcements#new-notice", label: t("dashboard.ctaPostNotice"), icon: AnnounceIcon },
      ] : [
        { href: "/dashboard/fees", label: "Collect fees", icon: FeesIcon },
        { href: "/dashboard/admissions", label: "Admission enquiries", icon: AdmissionsIcon },
        { href: "/dashboard/announcements#new-notice", label: t("dashboard.ctaPostNotice"), icon: AnnounceIcon },
      ]} />
      <TodoPanel session={session} />
      {!higherEd && (
        <Suspense fallback={<div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-md border border-hair bg-surface" />)}</div>}>
          <TodayNumbers />
        </Suspense>
      )}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("common.students")} value={s?.students ?? "—"} tone="gold" />
        {/* staff numbers are HR's (Eternity HR), not the college office's */}
        {!higherEd && <StatCard label={t("roles.staff")} value={s?.staff ?? "—"} />}
        <StatCard label={t("nav.allotments")} value={s?.allotments ?? "—"} />
        {/* schools: marks are the teachers' and the principal's job, so the office card is report cards instead */}
        {higherEd
          ? <StatCard label={t("marks.released")} value={`${s?.released ?? 0}`} sub={`${s?.draft ?? 0} ${t("marks.draft").toLowerCase()}`} tone="up" />
          : <StatCard label={t("nav.reportCards")} value="Print" sub="Report cards for a class, once marks are released" href="/dashboard/report-cards" />}
      </div>

      <FleetStrip />
      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

async function TodayNumbers() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("office_today" as never);
  const d = data as unknown as OfficeDay | null;
  if (!d) return null;
  const open = Object.values(d.enquiries ?? {}).reduce((a, b) => a + Number(b), 0);
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Fees collected today" value={inr(d.collected_today)} sub={`${d.receipts_today} receipt${d.receipts_today === 1 ? "" : "s"} · day-end summary`} tone="gold" href="/dashboard/fees?view=dayend" />
      <StatCard label="Open enquiries" value={open} sub={d.follow_ups_due ? `${d.follow_ups_due} follow-up${d.follow_ups_due === 1 ? "" : "s"} due` : "No follow-ups due"} tone={d.follow_ups_due ? "watch" : "ink"} href="/dashboard/admissions" />
      <StatCard label="Visitors today" value={d.visitors_today} sub={d.visitors_inside ? `${d.visitors_inside} still inside` : "None inside now"} href="/dashboard/front-desk" />
      <StatCard label="ID cards to print" value={d.id_cards_to_print} sub={`${d.certificates_month} certificate${d.certificates_month === 1 ? "" : "s"} issued this month`} tone={d.id_cards_to_print ? "watch" : "ink"} href="/dashboard/students" />
    </div>
  );
}
