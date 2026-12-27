/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader, Section, Status, Table, Empty, td, linkCls } from "@/components/ui";
import { Bars, Card, Ring } from "@/components/charts";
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
      {error && <p className="mb-4 text-[13px] text-cx-bad">Can&apos;t load this. Try again.</p>}
      <div className="mb-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Buses on the road" href="/transport/live">
          <Ring part={Number(o.running ?? 0)} whole={Number(o.buses ?? 0)} label="Buses on the road" facts={[{ label: "Riders", v: o.riders ?? 0 }, { label: "Routes", v: o.routes ?? 0 }, { label: "Trips today", v: o.trips_today ?? 0 }]} />
        </Card>
        <Card title="Today">
          <Bars label="Today" rows={[
            { label: "Runs without a driver", v: Number(o.no_driver ?? 0), late: true, href: "/transport/buses" }, { label: "Runs without a conductor", v: Number(o.no_conductor ?? 0), href: "/transport/buses" },
            { label: "Relief crew today", v: Number(o.substitutes_today ?? 0), href: "/transport/roster" }, { label: "Running but not sending", v: Number(o.silent ?? 0), late: true, href: "/transport/live" },
          ]} />
        </Card>
        <Card title="Papers and service">
          <Bars label="Papers and service" rows={[
            { label: "Papers expired", v: Number(o.docs_expired ?? 0), late: true, href: "/transport/records" }, { label: "Papers due in 30 days", v: Number(o.docs_due ?? 0), href: "/transport/records" },
            { label: "Service due in 7 days", v: Number(o.service_due ?? 0), href: "/transport/records" }, { label: "GPS trackers silent for a day", v: Number(o.devices_silent ?? 0) },
          ]} />
        </Card>
      </div>

      <div>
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
