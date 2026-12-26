import "server-only";
import type { Ctx } from "@/lib/context";

/* eslint-disable @typescript-eslint/no-explicit-any */
// The institution's IT coordinator (0970-0976): shared Issues and tickets to Eternity live in the public schema, the
// same for every product. A function that is not on the database yet answers { missing: true }, so a page can say
// "Not available yet" instead of failing.
export type ItAnswer<T> = { data: T | null; error: string | null; missing: boolean };

export async function itRpc<T = any>(ctx: Pick<Ctx, "db">, fn: string, args: Record<string, unknown>): Promise<ItAnswer<T>> {
  const { data, error } = await (ctx.db as any).schema("public").rpc(fn, args);
  if (error) {
    const missing = error.code === "PGRST202" || /could not find the function|does not exist/i.test(error.message ?? "");
    return { data: null, error: missing ? null : "That could not be loaded. Try again.", missing };
  }
  if (data && typeof data === "object" && "error" in data && data.error) return { data: null, error: String(data.error), missing: false };
  return { data: data as T, error: null, missing: false };
}

export const PRODUCTS: [string, string][] = [
  ["desk", "Desk"], ["campustwin", "CampusTwin"], ["finance", "Finance"], ["hr", "HR"], ["ops", "Operations"],
  ["placement", "Placement"], ["alumni", "Alumni"], ["other", "Other"],
];
export const PRODUCT_NAME: Record<string, string> = Object.fromEntries(PRODUCTS);
export const PRIORITIES: [string, string][] = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]];
export const STATUS_NAME: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting for you", resolved: "Resolved" };

export type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: string | null };
export type TicketRow = { id: number; ref: string; title: string; product: string; priority: string; status: string; updated_at: string; replies: number; waiting_on_you: boolean };
export type TicketFull = {
  ticket: { id: number; ref: string; title: string; body: string; product: string; priority: string; status: string; context: unknown; created_at: string; created_by: string | null };
  messages: { id: number; by: string | null; side: "institution" | "eternity"; body: string; at: string }[];
};
