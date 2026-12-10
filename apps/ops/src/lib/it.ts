import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { OpsCtx as Ctx } from "@/lib/context";

// The institution's IT coordinator (0970, 0975): settings and fixes, never data. The database decides every call; these helpers
// only reach the shared IT functions (public schema) with the signed-in person's own session.
export const IT_PRODUCT = "ops";

export type ItRpc<T> = { data: T | null; error: string | null; missing: boolean };

// A shared IT function. `missing` = it is not in the database yet (the page says "Not available yet" instead of failing).
export async function itRpc<T = any>(ctx: Ctx, fn: string, args: Record<string, unknown>): Promise<ItRpc<T>> {
  const { data, error } = await (ctx.db as any).schema("public").rpc(fn, args);
  if (error) {
    const missing = error.code === "PGRST202" || /could not find the function|does not exist/i.test(String(error.message ?? ""));
    return { data: null, error: missing ? null : "That did not work. Please try again.", missing };
  }
  if (data && typeof data === "object" && !Array.isArray(data) && "error" in data && data.error) return { data: null, error: String(data.error), missing: false };
  return { data: data as T, error: null, missing: false };
}

// May this person open Issues and Tickets (the coordinator, the head, the main admin, an owner login)?
export async function itDesk(ctx: Ctx): Promise<{ it: boolean; desk: boolean; main_admin: boolean }> {
  if (!ctx.orgId) return { it: false, desk: false, main_admin: false };
  const r = await itRpc<{ it: boolean; desk: boolean; main_admin: boolean }>(ctx, "it_my_context", { p_org: ctx.orgId });
  return r.data ?? { it: ctx.it, desk: ctx.it, main_admin: false };
}

export const TICKET_PRODUCTS: [string, string][] = [
  ["ops", "Operations"], ["campustwin", "CampusTwin"], ["finance", "Finance"], ["hr", "HR"], ["desk", "Desk"], ["placement", "Placement"], ["alumni", "Alumni"], ["other", "Other"],
];
export const PRIORITIES: [string, string][] = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]];
export const STATUS_LABEL: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting on you", resolved: "Resolved" };
export const productLabel = (p: string) => Object.fromEntries(TICKET_PRODUCTS)[p] ?? p;
