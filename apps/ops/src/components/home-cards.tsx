/* eslint-disable @typescript-eslint/no-explicit-any */
import { unitsOf, type OpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import { getHostels } from "@/lib/hostel/data";
import { MEALS } from "@/lib/mess/data";
import { Bars, Card, Columns, Ring, ShareBar, LATE, MARK } from "@/components/charts";

// Home, one graph for each area the person works in. The figures come from the same functions as the area's own first page;
// the database decides which units they count. An area that cannot be read is left out.

const n = (v: unknown) => Number(v ?? 0) || 0;
const Line = ({ children }: { children: React.ReactNode }) => <p className="text-[14px] text-cx-text-2">{children}</p>;

export async function HostelCard({ ctx }: { ctx: OpsCtx }) {
  const list = await getHostels(ctx);
  if (!list.length) return null;
  const sum = (k: "beds" | "taken" | "out_now" | "late_now") => list.reduce((t, h) => t + n(h[k]), 0);
  return (
    <Card title={list.length > 1 ? "Beds taken" : `Beds taken in ${list[0].name}`} href="/hostel">
      <Ring part={sum("taken")} whole={sum("beds")} label="Beds taken" facts={[{ label: "Free", v: Math.max(0, sum("beds") - sum("taken")) }, { label: "Out on a pass", v: sum("out_now") }, { label: "Late back", v: sum("late_now") }]} />
    </Card>
  );
}

export async function MessCard({ ctx }: { ctx: OpsCtx }) {
  const db = loose(ctx.db);
  const { data: list } = await db.rpc("ops_mess_list");
  const mess = ((list ?? []) as any[])[0];
  if (!mess) return null;
  const { data } = await db.rpc("mess_counts", { p_mess: Number(mess.unit_id), p_day: todayIST() });
  const rows = (data ?? []) as { meal: string; expected: number; served: number }[];
  const meals = MEALS.map(([k, label]) => ({ label, a: rows.filter((r) => r.meal === k).reduce((t, r) => t + n(r.served), 0), b: rows.filter((r) => r.meal === k).reduce((t, r) => t + n(r.expected), 0) })).filter((m) => m.a || m.b);
  return (
    <Card title={`Meals today in ${mess.name}`} href={`/mess/counts?m=${mess.unit_id}`}>
      {meals.length ? <Columns rows={meals} a="Served" b="Expected" label="Meals today" /> : <Line>Nobody is on the meal plan today.</Line>}
    </Card>
  );
}

export async function TransportCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("ops_transport_overview");
  if (!data) return null;
  const o = data as Record<string, unknown>;
  return (
    <Card title="Buses on the road" href="/transport/live">
      <Ring part={n(o.running)} whole={n(o.buses)} label="Buses on the road" facts={[{ label: "Trips today", v: n(o.trips_today) }, { label: "Riders", v: n(o.riders) }, { label: "Runs without a driver", v: n(o.no_driver) }]} />
    </Card>
  );
}

export async function LibraryCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("ops_lib_summary");
  if (!data) return null;
  const k = data as Record<string, unknown>;
  return (
    <Card title="Books out on loan" href="/library">
      <ShareBar label="Books out" parts={[
        { label: "In time", v: Math.max(0, n(k.out) - n(k.overdue)), color: MARK, href: "/library/loans" },
        { label: "Late", v: n(k.overdue), color: LATE, href: "/library/loans?v=overdue" },
      ]} />
      <div className="mt-5"><Bars label="Library today" rows={[{ label: "Lent today", v: n(k.issued_today) }, { label: "Back today", v: n(k.returned_today) }, { label: "Reservations ready", v: n(k.holds_ready), href: "/library/holds" }]} /></div>
    </Card>
  );
}

export async function StoresCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("ops_inv_summary");
  if (!data) return null;
  const k = data as Record<string, unknown>;
  return (
    <Card title="Stores" href="/inventory">
      <Bars label="Stores" rows={[
        { label: "Items at or below minimum", v: n(k.low), late: n(k.low) > 0, href: "/inventory" },
        { label: "Items out of stock", v: n(k.out_of_stock), late: n(k.out_of_stock) > 0, href: "/inventory/items" },
        { label: "Purchase requests to approve", v: n(k.requests_waiting), href: "/inventory/requests" },
        { label: "Stock entries today", v: n(k.moves_today), href: "/inventory/moves" },
      ]} />
    </Card>
  );
}

export async function DeskCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("ops_fd_summary");
  if (!data) return null;
  const k = data as Record<string, unknown>;
  return (
    <Card title="Visitors today" href="/front-desk">
      <Bars label="Front desk today" rows={[
        { label: "Signed in", v: n(k.visitors_today), href: "/front-desk/day" },
        { label: "Still inside", v: n(k.visitors_inside), href: "/front-desk" },
        ...(ctx.school.higherEd ? [] : [{ label: "Pick-up passes waiting", v: n(k.passes_waiting), href: "/front-desk/passes" }]),
        { label: "Calls, couriers and keys open", v: n(k.open_items), href: "/front-desk/log" },
      ]} />
    </Card>
  );
}

export async function GateCard({ ctx }: { ctx: OpsCtx }) {
  const ids = unitsOf(ctx, "gate").map((u) => u.id);
  if (!ids.length) return null;
  // counted by the database, so a busy gate is never cut short
  const count = (dir: "in" | "out", flagged = false) => {
    const q = loose(ctx.db).schema("ops").from("gate_log").select("id", { count: "exact", head: true }).in("ops_unit_id", ids).eq("direction", dir).gte("at", `${todayIST()}T00:00:00+05:30`);
    return (flagged ? q.eq("result", "flagged") : q) as PromiseLike<{ count: number | null }>;
  };
  const [i, o, fi, fo] = await Promise.all([count("in"), count("out"), count("in", true), count("out", true)]);
  return (
    <Card title="Through the gate today" href="/gate/log">
      <Columns height={170} label="Gate today" a="All" b="Flagged" rows={[{ label: "In", a: n(i.count), b: n(fi.count) }, { label: "Out", a: n(o.count), b: n(fo.count) }]} />
    </Card>
  );
}

export async function RepairsCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("facilities_summary");
  if (!data) return null;
  const k = data as Record<string, unknown>;
  return (
    <Card title="Repairs open" href="/maintenance">
      <ShareBar label="Repairs open" parts={[
        { label: "In time", v: Math.max(0, n(k.open) - n(k.overdue)), color: MARK, href: "/maintenance" },
        { label: "Late", v: n(k.overdue), color: LATE, href: "/maintenance?show=overdue" },
      ]} />
      <div className="mt-5"><Bars label="Repairs" rows={[{ label: "Not assigned yet", v: n(k.new), href: "/maintenance?show=new" }, { label: "Fixed in 7 days", v: n(k.done_7d) }, { label: "Bookings waiting", v: n(k.pending_bookings), href: "/facilities/bookings" }]} /></div>
    </Card>
  );
}

export async function AssetsCard({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db).rpc("facilities_summary");
  if (!data) return null;
  const k = data as Record<string, unknown>;
  return (
    <Card title={`Assets in use: ${n(k.assets)}`} href="/assets">
      <Bars label="Assets that need a look" rows={[{ label: "Warranty ends in 30 days", v: n(k.warranty_30d) }, { label: "Yearly contract (AMC) ends in 30 days", v: n(k.amc_30d) }, { label: "AMC has ended", v: n(k.amc_lapsed), late: n(k.amc_lapsed) > 0 }]} />
    </Card>
  );
}
