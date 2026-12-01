/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase";

// Tables and functions added after database.types.ts was last generated (the open API, webhooks and import tables of this
// package) are read through this loose view of the signed-in client. Row security still decides everything.
type Db = Awaited<ReturnType<typeof createClient>>;
export type Loose = {
  rpc(fn: string, args?: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }>;
  from(table: string): any;
};
export const loose = (db: Db) => db as unknown as Loose;

export const when = (ts: string | null) =>
  ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never";
