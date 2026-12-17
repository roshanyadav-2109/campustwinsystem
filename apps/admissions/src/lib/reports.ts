import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

export const GROUPS: [string, string][] = [
  ["source", "Source"], ["campaign", "Campaign"], ["utm_source", "utm_source"], ["utm_medium", "utm_medium"], ["utm_campaign", "utm_campaign"],
  ["programme", "Programme"], ["counsellor", "Counsellor"], ["city", "City"], ["state", "State"], ["week", "Week"],
];
export type FunnelRow = { key: string; label: string; leads: number; contacted: number; interested: number; visited: number; applied: number; fee_paid: number; offered: number; admitted: number; lost: number; cost: number | null };

export const asDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
export const asGroup = (v: string | undefined) => (GROUPS.some(([k]) => k === v) ? (v as string) : "source");

export async function funnelBy(ctx: Ctx, by: string, from: string | null, to: string | null): Promise<FunnelRow[]> {
  const { data } = await loose(ctx.db).rpc("funnel_by", { p_org: ctx.org.id, p_by: by, p_from: from, p_to: to });
  return ((data ?? []) as FunnelRow[]).map((r) => ({ ...r, cost: r.cost == null ? null : Number(r.cost) }));
}
