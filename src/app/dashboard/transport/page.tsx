import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody } from "@/components/ui/card";
import { RideTracker } from "@/components/transport/ride-tracker";
import { FleetBoard } from "@/components/transport/fleet-board";
import { getMyRides, getFleet, getFleetSummary, getCrewContext } from "@/lib/data/transport";
import { numParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";
import { sendToOps } from "@/lib/ops-redirect";
import { BusPassCard, type BusPass } from "@/components/transport/bus-pass-card";
import { createClient } from "@/lib/supabase/server";
import { Filter, FilterBar, PageHead } from "@/ui/parts";
import { PanelButton } from "@/components/student/record-list";
import { BusRequest, type BusOptions } from "@/components/transport/bus-request";
import { getMyChildren } from "@/lib/data/analytics";

type SP = Promise<Record<string, string | string[] | undefined>>;
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export default async function TransportPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/transport");
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;
  const { t } = await getDashT();
  // The server clock, handed to the client so "last seen" cannot be thrown off
  // by a device whose own clock is wrong.
  const serverNow = new Date().toISOString();

  const rideLabels = {
    notRunning: t("transport.notRunning"), signalLost: t("transport.signalLost"),
    arrivingIn: t("transport.arrivingIn"), min: t("transport.min"),
    passedYourStop: t("transport.passedYourStop"), stopAway: t("transport.stopAway"),
    stopsAway: t("transport.stopsAway"), onRoute: t("transport.onRoute"),
    yourStop: t("transport.yourStop"), scheduled: t("transport.scheduled"),
    conductor: t("transport.conductor"), driver: t("transport.driver"), crew: t("transport.crew"),
    lastSeen: t("transport.lastSeen"), minAgo: t("transport.minAgo"),
    estimateNote: t("transport.estimateNote"), routeStops: t("transport.routeStops"),
    nextStop: t("transport.nextStop"), stopsRemaining: t("transport.stopsRemaining"),
    updated: t("transport.updated"), notStarted: t("transport.notStarted"),
    // Kept as the raw "{n}s ago" template: the tracker fills n in every second.
    secondsAgo: t("transport.secondsAgo"),
    route: t("transport.route"), morning: t("transport.morning"), afternoon: t("transport.afternoon"),
  };

  // ---- Crew: their own bus lives on the conductor screen ----
  // A narrow column even on a monitor — the crew screen is a phone screen, and
  // this page is only the door to it.
  if (session.effectiveRole === "transport" && !session.transportHead) {
    // bus crew with Eternity Operations: the conductor console is there
    sendToOps(session, "transport", "/transport/conductor");
    const ctx = await getCrewContext();
    return (
      <div>
        <PageHeader title={t("transport.title")} description={ctx ? `${ctx.busCode} ${ctx.routeName}` : undefined} />
        {ctx ? (
          <Card>
            <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="t-h3 text-ink-900">{ctx.routeCode} {ctx.routeName}</div>
                <div className="mt-0.5 text-[13px] text-ink-500">
                  {t("transport.bus")} {ctx.busCode}
                  {ctx.registration && ` ${ctx.registration}`}
                </div>
              </div>
              <Link prefetch={false} href="/dashboard/transport/conductor" className="inline-flex h-12 shrink-0 items-center justify-center rounded-sm bg-gold-500 px-5 text-[15px] font-medium text-ink-900 hover:bg-gold-700 hover:text-gold-100">
                {t("transport.openConsole")}
              </Link>
            </CardBody>
          </Card>
        ) : (
          <EmptyState art="no-bus-assigned" title={t("transport.noBusAssigned")} hint={t("transport.noBusAssignedHint")} />
        )}
      </div>
    );
  }

  // ---- Families: the bus their own child rides ----
  if (session.role === "student" || session.role === "guardian") {
    const [rides, kids] = await Promise.all([getMyRides(),
      session.role === "guardian" ? getMyChildren().then((c) => c.map((k) => ({ id: k.id, name: k.full_name })))
        : Promise.resolve(session.studentId ? [{ id: session.studentId, name: session.fullName }] : [])]);
    // Siblings switch the whole tracker rather than stacking two maps, the same
    // way attendance switches child.
    const wanted = numParam(sp.child);
    const childId = kids.find((k) => k.id === wanted)?.id ?? rides[0]?.studentId ?? kids[0]?.id;
    const ride = rides.find((r) => r.studentId === childId);
    // not on the bus: a college student, or a school parent, may ask for a route and stop (1127)
    const options = !ride && childId ? ((await (await createClient()).rpc("my_transport_request" as never, { p_student: childId } as never)).data ?? null) as unknown as BusOptions | null : null;
    // the rider's bus pass for this year (issued by the transport desk in Eternity Operations; 0317 lets the family read it)
    const todayIST = istToday();
    const year = await getCurrentYear();
    const pass = ride && year ? ((await (await createClient()).schema("ops").from("bus_pass" as never).select("code, valid_to, status, issued_at")
      .eq("student_id" as never, ride.studentId as never).eq("academic_year_id" as never, year.id as never).eq("status" as never, "active" as never)
      .order("issued_at", { ascending: false }).limit(1)).data ?? [])[0] as unknown as BusPass | undefined : undefined;
    return (
      <div>
        <PageHead title={t("transport.title")}>
          {ride && pass && (!pass.valid_to || pass.valid_to >= todayIST) && <PanelButton key={`p${ride.studentId}`} label="Bus pass"><BusPassCard pass={pass} name={ride.studentName} /></PanelButton>}
        </PageHead>
        {kids.length > 1 && (
          <FilterBar label="Child"><Filter label="Student" items={kids.map((k) => ({ href: `/dashboard/transport?child=${k.id}`, label: k.name, active: k.id === childId }))} /></FilterBar>
        )}
        {ride ? <RideTracker key={ride.studentId} ride={ride} labels={rideLabels} serverNow={serverNow} />
          : options?.allowed && !options.riding && childId ? <BusRequest key={childId} studentId={childId} options={options} />
          : <p>{t("transport.noTransport")}. {t("transport.noTransportHint")}</p>}
      </div>
    );
  }

  // ---- Office, principal and teaching staff: the fleet ----
  // The board's own tiles can only count the rows it was handed; the summary is
  // the year's real fleet, so the server number wins where there is one.
  //
  // Teaching staff are NOT office: RLS gives them no bus_live rows at all, so a
  // fleet board would confidently report every bus as "Not running" and the
  // tiles as "0 / 4" while buses were on the road. Saying nothing is honest;
  // saying zero is not.
  if (!session.seesAll && !session.transportHead) {
    return (
      <div>
        <PageHeader title={t("transport.title")} />
        <EmptyState art="no-access" title={t("transport.staffNoLive")} hint={t("transport.staffNoLiveHint")} />
      </div>
    );
  }

  // the transport desk (office, principal, transport in-charge) works in Eternity Operations
  sendToOps(session, "transport", "/transport");
  const [rows, summary] = await Promise.all([getFleet(), getFleetSummary()]);
  return (
    <div>
      <PageHeader
        title={t("transport.title")}
        description={t("transport.fleetIntro")}
        // Allotting riders is office work, and the sidebar is the only other way in.
        actions={session.staffRole === "office" || session.transportHead ? (
          <Link prefetch={false}
            href="/dashboard/transport/riders"
            className="inline-flex h-9 items-center rounded-sm border border-hair bg-surface px-3 text-[13px] font-medium text-ink-900 hover:bg-panel"
          >
            {t("transport.riderAdmin")}
          </Link>
        ) : undefined}
      />
      {rows.length === 0 ? (
        <EmptyState art="no-bus" title={t("transport.noBuses")} />
      ) : (
        <FleetBoard rows={rows} summary={summary} />
      )}
    </div>
  );
}
