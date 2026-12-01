/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { Kpi, PageHeader, Section, Status, Table, Empty, kpiStrip, td, linkCls } from "@/components/ui";
import { getTransport, fleet, ageSec, mins } from "@/lib/transport/data";
import { AutoRefresh } from "./_ui/refresh";

export const metadata = { title: "Transport" };

// The transport desk's home: today's numbers for the routes this person runs, buses on the road, and what is due.
export default async function TransportHome() {
  const t = await getTransport();
  if (!t.modules.transport) redirect("/home");
  if (!t.desk) redirect(t.crew ? "/transport/conductor" : "/home");

  const [{ data: ov, error }, f] = await Promise.all([t.ldb.rpc("ops_transport_overview"), fleet(t)]);
  const o = (ov ?? {}) as Record<string, any>;
  const busIds = f.buses.map((b) => b.id);
  const { data: lives } = busIds.length
    ? await t.ldb.schema("ops").from("bus_live").select("bus_id, route_id, is_running, eta_seconds, next_stop_id, stops_remaining, updated_at").in("bus_id", busIds).eq("is_running", true)
    : { data: [] };
  const stopIds = (lives ?? []).map((l: any) => l.next_stop_id).filter(Boolean);
  const { data: stops } = stopIds.length ? await t.ldb.schema("ops").from("route_stop").select("id, name").in("id", stopIds) : { data: [] };

  return (
    <div>
      <AutoRefresh seconds={30} />
      <PageHeader title="Transport" sub={o.all ? "Every route group of the campus" : t.groups.map((g) => g.name).join(", ") || undefined} />
      {error && <p className="mb-4 text-[13px] text-cx-bad">The summary could not be loaded.</p>}
      <div className={kpiStrip}>
        <Kpi label="Buses on the road" value={`${o.running ?? 0} / ${o.buses ?? 0}`} sub={o.silent ? `${o.silent} not sending` : undefined} />
        <Kpi label="Riders" value={o.riders ?? 0} sub={`${o.routes ?? 0} routes`} />
        <Kpi label="Trips today" value={o.trips_today ?? 0} sub={o.substitutes_today ? `${o.substitutes_today} with relief crew` : undefined} />
        <Kpi label="Papers expired" value={o.docs_expired ?? 0} sub={`${o.docs_due ?? 0} due in 30 days`} />
        <Kpi label="Service due" value={o.service_due ?? 0} sub="within 7 days" />
      </div>

      {(o.no_conductor > 0 || o.no_driver > 0 || o.devices_silent > 0 || o.docs_expired > 0) && (
        <Section title="Needs attention">
          <ul className="space-y-1.5 text-[13.5px] text-cx-text-2">
            {o.no_driver > 0 && <li><Status tone="bad">{o.no_driver} run{o.no_driver === 1 ? "" : "s"} without a driver</Status> <Link href="/transport/buses" className={linkCls}>Buses and crew</Link></li>}
            {o.no_conductor > 0 && <li><Status tone="warn">{o.no_conductor} run{o.no_conductor === 1 ? "" : "s"} without a conductor</Status> <Link href="/transport/buses" className={linkCls}>Buses and crew</Link></li>}
            {o.docs_expired > 0 && <li><Status tone="bad">{o.docs_expired} expired paper{o.docs_expired === 1 ? "" : "s"}</Status> <Link href="/transport/records" className={linkCls}>Papers</Link></li>}
            {o.devices_silent > 0 && <li><Status tone="warn">{o.devices_silent} GPS tracker{o.devices_silent === 1 ? "" : "s"} silent for a day</Status></li>}
          </ul>
        </Section>
      )}

      <div className="mt-4">
        <Section title="On the road now" flush right={<Link href="/transport/live" className={linkCls}>Live buses</Link>}>
          {(lives ?? []).length === 0 ? <Empty>No bus is running right now.</Empty> : (
            <Table head={[{ label: "Bus" }, { label: "Route" }, { label: "Next stop" }, { label: "Arrives in" }, { label: "Last position" }]}>
              {(lives ?? []).map((l: any) => {
                const b = f.buses.find((x) => x.id === l.bus_id); const r = f.routes.find((x) => x.id === l.route_id);
                const age = ageSec(l.updated_at) ?? 0;
                return (
                  <tr key={l.bus_id}>
                    <td className={td}><Link href={`/transport/live?bus=${l.bus_id}`} className={linkCls}>{b?.code ?? l.bus_id}</Link></td>
                    <td className={td}>{r ? `${r.code} ${r.name}` : ""}</td>
                    <td className={td}>{(stops ?? []).find((s: any) => s.id === l.next_stop_id)?.name ?? ""}{l.stops_remaining ? ` (${l.stops_remaining} left)` : ""}</td>
                    <td className={td}>{mins(l.eta_seconds)}</td>
                    <td className={td}><Status tone={age > 300 ? "bad" : age > 60 ? "warn" : "ok"}>{age < 60 ? "just now" : mins(age) + " ago"}</Status></td>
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
