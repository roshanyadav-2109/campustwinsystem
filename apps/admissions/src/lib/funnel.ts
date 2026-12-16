import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

export type Funnel = {
  cycle: string | null; total: number; overdue: number; unassigned: number; today: number;
  stages: Record<string, number>;
  sources: { name: string; leads: number; applied: number; admitted: number; cost: number | null }[];
  counsellors: { user_id: string | null; name: string; leads: number; contacted: number; applied: number; overdue: number }[];
  programmes: { code: string; name: string; leads: number; applied: number; intake: number | null }[];
  lost: Record<string, number>;
};

// adm.funnel (1041): counts of the enquiries this person may see, current cycle.
export async function funnelOf(ctx: Ctx): Promise<Funnel | null> {
  const { data } = await loose(ctx.db).rpc("funnel", { p_org: ctx.org.id });
  return (data ?? null) as Funnel | null;
}

/** Enquiries that reached a stage or went further (lost ones count only where they were lost: not tracked, so they are left out). */
export function reached(f: Funnel, stage: string): number {
  const order = ["new", "contacted", "interested", "visit_booked", "visited", "applied", "offered", "admitted"];
  const i = order.indexOf(stage);
  return order.slice(i).reduce((n, s) => n + (f.stages[s] ?? 0), 0);
}
