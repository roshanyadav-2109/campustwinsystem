import { ProgressIcon, LeaveIcon, ReportIcon } from "@/components/icons";
import { type Session } from "@/lib/session";
import { getT, getDashT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getRideSummaries } from "@/lib/data/transport";
import { EmptyState } from "@/components/ui/empty";
import { DashHeader, AnnouncementsPanel, EventsPanel, QuickLinks, transportCardLabels, ActionButtons } from "@/components/dashboards/parts";
import { TransportCard } from "@/components/transport/transport-card";
import { transportOn } from "@/lib/transport-on";
import { GuardianHome, type ChildHome } from "@/components/dashboards/guardian-home";
import { getLatestReceipts } from "@/lib/data/fees";
import { createAdminClient } from "@/lib/supabase/admin";

// Parent view (0252): today for each child, one read for all of them. A parent
// with several children switches between them on the page.
export async function GuardianDashboard({ session }: { session: Session }) {
  const { t } = await getT(session.school.edition);
  const supabase = await createClient();
  const { data } = await supabase.rpc("guardian_home" as never);
  const kids = ((data ?? []) as ChildHome[]);
  if (!kids.length) {
    return (<div><DashHeader name={session.fullName} emoji="🙏" /><EmptyState title={t("common.noData")} /></div>);
  }
  // APAAR IDs: only the office reads identity records, so read them here for this parent's own children (guardian_home is theirs only)
  const { data: idn } = await createAdminClient().from("student_identity" as never).select("student_id, apaar_id").in("student_id", kids.map((k) => k.id));
  const apaar = Object.fromEntries(((idn ?? []) as { student_id: number; apaar_id: string | null }[]).map((r) => [r.student_id, r.apaar_id]));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

  return (
    <div>
      <DashHeader name={session.fullName} emoji="🙏" />
      <ActionButtons followChild actions={[
        { href: "/dashboard/progress", label: t("dashboard.ctaChildProgress"), icon: ProgressIcon },
        // a college parent doesn't apply leave (the student does); report cards are a school thing, colleges have Results
        ...(session.school.higherEd ? [] : [{ href: "/dashboard/leave", label: t("dashboard.ctaApplyLeave"), icon: LeaveIcon }]),
        { href: session.school.higherEd ? "/dashboard/results" : "/dashboard/report-cards", label: t("dashboard.ctaReportCard"), icon: ReportIcon },
      ]} />

      <GuardianHome kids={kids} today={today} feesOn={!!session.school.modules?.fees} healthOn={!session.school.higherEd} apaar={apaar} apaarLabel={session.school.higherEd ? "APAAR / ABC ID" : "APAAR ID"}
        receipts={session.school.modules?.fees ? await getLatestReceipts(kids.map((k) => k.id)).catch(() => ({})) : {}} />

      <BusStrip childIds={kids.map((k) => k.id)} showNames={kids.length > 1} />

      <div className="mb-6"><QuickLinks role="guardian" /></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

// One card per child who actually rides a bus. A family with no transport gets
// nothing here — not an empty state, not a placeholder.
async function BusStrip({ childIds, showNames }: { childIds: number[]; showNames: boolean }) {
  if (!(await transportOn())) return null;
  const rides = await getRideSummaries(childIds);
  if (!rides.length) return null;
  const { t } = await getDashT();
  const labels = transportCardLabels(t);
  return (
    <div className="mb-6 grid gap-4 sm:grid-cols-2">
      {rides.map((ride) => (
        <TransportCard
          serverNow={new Date().toISOString()}
          key={ride.studentId}
          ride={ride}
          labels={labels}
          title={showNames ? t("transport.childBus", { name: ride.studentName.split(" ")[0] }) : undefined}
        />
      ))}
    </div>
  );
}
