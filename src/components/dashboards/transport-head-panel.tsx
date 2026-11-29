import { createClient } from "@/lib/supabase/server";
import { StatCard } from "@/components/dashboards/parts";
import { transportOn } from "@/lib/transport-on";

// The transport in-charge's home panel (0257): the fleet now and the setup gaps
// to fix, from one database call. Shown only to the in-charge (and the office's
// own dashboard keeps its fleet strip); the principal no longer runs transport.
type Summary = {
  buses: number; running: number; silent: number; late: number;
  trips_today: number; stops_reached_today: number; riders: number;
  routes_without_conductor: number; riders_without_stop: number; transport_fee_overdue: number;
};

export async function TransportHeadPanel() {
  if (!(await transportOn())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("transport_head_summary" as never);
  if (error || !data) return null;
  const s = data as unknown as Summary;
  const n = (v: unknown) => Number(v ?? 0);
  return (
    <section className="mb-6" aria-label="Transport">
      <div className="mb-2.5 text-[13px] font-semibold text-ink-900">Transport today</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Buses running" value={n(s.running)} sub={`of ${n(s.buses)} in service`} tone={n(s.running) ? "up" : "ink"} href="/dashboard/transport" />
        <StatCard label="Running late" value={n(s.late)} sub={n(s.silent) ? `${n(s.silent)} not sending location` : "over 10 min behind"} tone={n(s.late) || n(s.silent) ? "watch" : "ink"} href="/dashboard/transport" />
        <StatCard label="Trips today" value={n(s.trips_today)} sub={`${n(s.stops_reached_today)} stops reached`} href="/dashboard/transport" />
        <StatCard label="Riders" value={n(s.riders)} sub={n(s.riders_without_stop) ? `${n(s.riders_without_stop)} without a stop` : "all have stops"} tone={n(s.riders_without_stop) ? "watch" : "ink"} href="/dashboard/transport/riders" />
        <StatCard label="Routes without a conductor" value={n(s.routes_without_conductor)} tone={n(s.routes_without_conductor) ? "watch" : "ink"} href="/dashboard/settings/transport" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Transport fees overdue" value={n(s.transport_fee_overdue)} sub="bills with a bus charge" tone={n(s.transport_fee_overdue) ? "watch" : "ink"} />
      </div>
    </section>
  );
}
