/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { Empty, PageHeader, Section, Status, Table, td, linkCls } from "@/components/ui";
import { requireDesk, fleet, ageSec, mins, hhmm, osm, SHIFT_LABEL } from "@/lib/transport/data";
import { fmtTime, todayIST } from "@/lib/format";
import { AutoRefresh } from "../_ui/refresh";
import { LiveMap, type MapBus, type MapStop } from "../_ui/live-map";

export const metadata = { title: "Live buses" };
type SP = Promise<Record<string, string | string[] | undefined>>;

// Every bus of my routes with its live position, and for one bus the ETA at every stop still ahead (0317 ops_stop_etas).
// The map (Leaflet + OpenStreetMap) loads in the browser only, so the Worker stays light.
export default async function LivePage({ searchParams }: { searchParams: SP }) {
  const t = await requireDesk();
  const sp = await searchParams;
  const f = await fleet(t);
  const busIds = f.buses.map((b) => b.id);
  const runIds = f.runs.map((r) => r.id);
  const [{ data: lives }, { data: trips }] = await Promise.all([
    busIds.length ? t.ldb.schema("ops").from("bus_live").select("*").in("bus_id", busIds) : Promise.resolve({ data: [] }),
    runIds.length ? t.ldb.schema("ops").from("trip").select("id, bus_assignment_id, shift, status, started_at, ended_at").in("bus_assignment_id", runIds).eq("service_date", todayIST()).order("started_at") : Promise.resolve({ data: [] }),
  ]);
  const running = (lives ?? []).filter((l: any) => l.is_running);
  const sel = Number(sp.bus) || running[0]?.bus_id || null;
  const live = (lives ?? []).find((l: any) => l.bus_id === sel) as any;
  const { data: etas } = sel && live?.is_running ? await t.ldb.rpc("ops_stop_etas", { p_bus: sel }) : { data: [] };
  const tripIds = (trips ?? []).map((x: any) => x.id);
  const { data: evs } = tripIds.length ? await t.ldb.schema("ops").from("trip_stop_event").select("trip_id").in("trip_id", tripIds).eq("event", "arrived") : { data: [] };
  const busOf = (id: number) => f.buses.find((b) => b.id === id);
  // the map: every bus with a position, and the stops of the selected bus's route (or of every route when none runs)
  const selRoute = live?.route_id ?? f.runs.find((r) => r.bus_id === sel)?.route_id ?? null;
  const routeIds = selRoute ? [selRoute] : f.routes.map((r) => r.id);
  const { data: stopRows } = routeIds.length ? await t.ldb.schema("ops").from("route_stop").select("id, route_id, name, lat, lng").in("route_id", routeIds).not("lat", "is", null).order("seq").limit(400) : { data: [] };
  const mapBuses: MapBus[] = ((lives ?? []) as any[]).filter((l) => l.lat != null && l.lng != null && busOf(l.bus_id))
    .map((l) => ({ id: l.bus_id, code: busOf(l.bus_id)?.code ?? "", lat: Number(l.lat), lng: Number(l.lng), running: !!l.is_running, ageSec: ageSec(l.updated_at), selected: l.bus_id === sel }));
  const mapStops: MapStop[] = ((stopRows ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, lat: Number(x.lat), lng: Number(x.lng),
    route: f.routes.find((r) => r.id === x.route_id)?.code ?? "", next: x.id === live?.next_stop_id }));
  const runOf = (id: number) => f.runs.find((r) => r.id === id);

  return (
    <div>
      <AutoRefresh seconds={20} />
      <PageHeader title="Live buses" sub="Refreshes every 20 seconds. Positions come from the crew phone or a GPS tracker." />
      {(mapBuses.length > 0 || mapStops.length > 0) && <div className="mb-4"><LiveMap buses={mapBuses} stops={mapStops} /></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Section title="Buses" flush>
          {f.runs.filter((r) => r.is_active).length === 0 ? <Empty>No bus runs a route of yours this year.</Empty> : (
            <Table head={[{ label: "Bus" }, { label: "Status" }, { label: "Next stop" }, { label: "In" }]}>
              {f.runs.filter((r) => r.is_active).map((r) => {
                const l = (lives ?? []).find((x: any) => x.bus_id === r.bus_id) as any;
                const age = ageSec(l?.updated_at);
                const tone = !l?.is_running ? "off" : (age ?? 0) > 300 ? "bad" : (age ?? 0) > 60 ? "warn" : "ok";
                return (
                  <tr key={r.id} className={r.bus_id === sel ? "bg-cx-raised" : ""}>
                    <td className={td}><Link href={`/transport/live?bus=${r.bus_id}`} className={linkCls}>{busOf(r.bus_id)?.code}</Link>
                      <span className="ml-1 text-cx-muted">{f.routes.find((x) => x.id === r.route_id)?.code}</span></td>
                    <td className={td}><Status tone={tone}>{!l?.is_running ? "Not running" : (age ?? 0) > 300 ? `Silent ${mins(age)}` : "Running"}</Status></td>
                    <td className={td}>{l?.is_running ? `${l.stops_remaining ?? ""} left` : ""}</td>
                    <td className={td}>{l?.is_running ? mins(l.eta_seconds) : ""}</td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>

        <Section title={sel ? `Bus ${busOf(sel)?.code ?? ""}` : "Stops"} flush
          right={live?.lat ? <a href={osm(live.lat, live.lng)} target="_blank" rel="noreferrer" className={linkCls}>Open on map</a> : undefined}>
          {!live?.is_running ? <Empty>{sel ? "This bus is not on a trip now." : "Choose a bus."}</Empty> : (
            <>
              <p className="border-b border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
                {live.speed_kmh != null ? `${Math.round(live.speed_kmh)} km/h · ` : ""}last position {fmtTime(live.updated_at)}. Times after the next stop are estimates.
              </p>
              <Table head={[{ label: "#" }, { label: "Stop" }, { label: "Timetable" }, { label: "Reached / expected" }]}>
                {((etas ?? []) as any[]).map((s) => (
                  <tr key={s.stop_id} className={s.stop_id === live.next_stop_id ? "bg-cx-raised" : ""}>
                    <td className={td}>{s.seq}</td>
                    <td className={td}>{s.name}</td>
                    <td className={td}>{hhmm(s.sched)}</td>
                    <td className={td}>{s.arrived_at ? <Status tone="ok">{fmtTime(s.arrived_at)}</Status>
                      : s.eta_at ? `${fmtTime(s.eta_at)} (${mins(s.eta_seconds)})` : <span className="text-cx-faint">passed</span>}</td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </Section>
      </div>

      <div className="mt-4">
        <Section title="Today's trips" flush>
          {(trips ?? []).length === 0 ? <Empty>No trips today yet.</Empty> : (
            <Table head={[{ label: "Bus" }, { label: "Run" }, { label: "Started" }, { label: "Ended" }, { label: "Stops reached" }, { label: "Status" }]}>
              {(trips ?? []).map((x: any) => {
                const r = runOf(x.bus_assignment_id);
                return (
                  <tr key={x.id}>
                    <td className={td}>{r ? busOf(r.bus_id)?.code : ""}</td>
                    <td className={td}>{SHIFT_LABEL[x.shift]}</td>
                    <td className={td}>{fmtTime(x.started_at)}</td>
                    <td className={td}>{x.ended_at ? fmtTime(x.ended_at) : ""}</td>
                    <td className={td}>{(evs ?? []).filter((e: any) => e.trip_id === x.id).length}</td>
                    <td className={td}><Status tone={x.status === "running" ? "ok" : x.status === "completed" ? "off" : "warn"}>
                      {{ running: "Running", completed: "Finished", cancelled: "Cancelled", auto_closed: "Closed (no signal)" }[x.status as string] ?? x.status}</Status></td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}
