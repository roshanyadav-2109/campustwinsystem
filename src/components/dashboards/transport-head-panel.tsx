import { createClient } from "@/lib/supabase/server";
import { transportOn } from "@/lib/transport-on";
import { Figures, num } from "@/components/lead/parts";
import { FactBlocks } from "@/components/student/record-list";
import Link from "@/components/ui/hover-link";

// The transport in-charge's home panel (0257): the fleet now and the setup gaps to fix, from one database call. Shown only to
// the in-charge (the office's own home keeps its bus line); the principal no longer runs transport.
type Summary = {
  buses: number; running: number; silent: number; late: number;
  trips_today: number; stops_reached_today: number; riders: number;
  routes_without_conductor: number; riders_without_stop: number; transport_fee_overdue: number;
};
const T = "/dashboard/transport", R = "/dashboard/transport/riders", S = "/dashboard/settings/transport";

export async function TransportHeadPanel() {
  if (!(await transportOn())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("transport_head_summary" as never);
  if (error || !data) return null;
  const s = data as unknown as Summary;
  const n = (v: unknown) => Number(v ?? 0);
  return (
    <>
      <Figures title="Transport today" items={[
        { title: "Buses running", value: num(s.running), word: `of ${num(s.buses)}`, href: T },
        { title: "Running late", value: num(s.late), bad: n(s.late) > 0, href: T },
        { title: "Riders without a stop", value: num(s.riders_without_stop), bad: n(s.riders_without_stop) > 0, word: `of ${num(s.riders)}`, href: R },
        { title: "Routes without a conductor", value: num(s.routes_without_conductor), bad: n(s.routes_without_conductor) > 0, href: S },
      ]} />
      <FactBlocks facts={[
        ["Trips today", <Link key="t" href={T} className="hover:underline">{num(s.trips_today)}</Link>], ["Stops reached", num(s.stops_reached_today)],
        ["Buses not sending location", n(s.silent) ? <b key="s" className="text-down">{num(s.silent)}</b> : "None"],
        ["Bus fee bills overdue", n(s.transport_fee_overdue) ? <b key="f" className="text-down">{num(s.transport_fee_overdue)}</b> : "None"],
      ]} />
    </>
  );
}
