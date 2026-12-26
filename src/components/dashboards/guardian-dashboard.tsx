import { headers } from "next/headers";
import { getCurrentYear, type Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getRideSummaries } from "@/lib/data/transport";
import { Empty } from "@/ui/parts";
import { TransportCard } from "@/components/transport/transport-card";
import { transportOn } from "@/lib/transport-on";
import { ParentHome } from "@/components/dashboards/parent/parent-home";
import { GuardianHome, type ChildHome } from "@/components/dashboards/guardian-home";
import { EventsCard } from "@/components/dashboards/family-parts";
import { NoticesCard } from "@/components/dashboards/family-notices";
import { getFamilyExtras, getFamilyEvents, getFamilyNotices, busLabels, type FamilyExtras } from "@/components/dashboards/family-data";
import { getLatestReceipts } from "@/lib/data/fees-family";
import { createAdminClient } from "@/lib/supabase/admin";

// Parent view (0252): today for each child, one read for all of them, plus each child's attendance days and
// latest marks (row security: a parent reads only their own children). The page switches children in the browser.
// On a computer the parent gets the approved Overview, one child at a time (parent/parent-home.tsx, 24 Dec 2026); phones keep the home
// below until their own design is made. Chosen here, not with CSS, so only one of the two is read from the database and sent.
export async function GuardianDashboard({ session }: { session: Session }) {
  const phone = /Mobi/i.test((await headers()).get("user-agent") ?? "");
  return phone ? <PhoneHome session={session} /> : <ParentHome session={session} />;
}

async function PhoneHome({ session }: { session: Session }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("guardian_home" as never);
  const kids = ((data ?? []) as ChildHome[]).filter((k, i, all) => all.findIndex((x) => x.id === k.id) === i);   // one tab per child
  if (!kids.length) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="sr-only">Home</h1>
        <Empty art="no-students" icon="students" title="No children linked" line="Ask the school office to link them." className="py-14" />
      </div>
    );
  }
  const ids = kids.map((k) => k.id);
  const feesOn = !!session.school.modules?.fees;
  const year = await getCurrentYear();
  const [idn, extrasList, gw, receipts, events, notices, genderRows] = await Promise.all([
    // APAAR IDs: only the office reads identity records, so read them here for this parent's own children (guardian_home is theirs only)
    createAdminClient().from("student_identity" as never).select("student_id, apaar_id").in("student_id", ids).then((r) => r.data),
    Promise.all(ids.map((id) => getFamilyExtras(id, year?.id ?? null).catch(() => null))),
    feesOn ? supabase.rpc("online_payment_available" as never).then((r) => r.data) : Promise.resolve(null),
    feesOn ? getLatestReceipts(ids).catch(() => ({})) : Promise.resolve({}),
    getFamilyEvents(),
    getFamilyNotices(),
    supabase.from("student").select("id, gender, photo_path").in("id", ids).then((r) => r.data ?? []),
  ]);
  const faces = new Map(genderRows.map((r) => [r.id, r] as const));
  const apaar = Object.fromEntries(((idn ?? []) as { student_id: number; apaar_id: string | null }[]).map((r) => [r.student_id, r.apaar_id]));
  const extras: Record<number, FamilyExtras> = {};
  ids.forEach((id, i) => { const x = extrasList[i]; if (x) extras[id] = x; });
  const online = !!((gw ?? []) as unknown as { provider: string }[])[0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

  return (
    <div className="flex flex-col gap-5">
      <GuardianHome kids={kids.map((k) => ({ ...k, gender: faces.get(k.id)?.gender, photo: faces.get(k.id)?.photo_path }))} extras={extras} today={today} feesOn={feesOn} online={online} healthOn={!session.school.higherEd}
        higherEd={!!session.school.higherEd} apaar={apaar} apaarLabel={session.school.higherEd ? "APAAR / ABC ID" : "APAAR ID"}
        receipts={receipts} events={<EventsCard events={events} />} />
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-6"><NoticesCard items={notices} /></div>
        <BusCards childIds={ids} showNames={kids.length > 1} />
      </div>
    </div>
  );
}

// One card per child who actually rides a bus. A family with no transport gets nothing here.
async function BusCards({ childIds, showNames }: { childIds: number[]; showNames: boolean }) {
  if (!(await transportOn())) return null;
  const rides = await getRideSummaries(childIds);
  if (!rides.length) return null;
  const { t } = await getDashT();
  const labels = busLabels(t);
  return (
    <>
      {rides.map((ride) => (
        <div key={ride.studentId} className="min-w-0 lg:col-span-6">
          <TransportCard serverNow={new Date().toISOString()} ride={ride} labels={labels}
            title={showNames ? t("transport.childBus", { name: ride.studentName.split(" ")[0] }) : undefined} />
        </div>
      ))}
    </>
  );
}
