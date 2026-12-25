import "server-only";
import { finService } from "@/lib/bank/service";
import { fetchPayments, GatewayError, type Cursor } from "@/lib/gateway-fetch";
import type { GatewayKeys } from "@/lib/gateway-test";
import { istDay, type GwRecord } from "@/lib/gateway-parse";

// Payments into a gateway's inbox (1077), and the sweep that reads a gateway's history for anything a notice missed: one page of
// the gateway per call, so a call stays within the Worker's limits.
type Added = { imported: number; errors: number; skipped: number; left: number; review: number };

export function parseKeys(config: Record<string, unknown> | null, secret: string | null): GatewayKeys {
  let sec: Record<string, string> = {};
  try { sec = secret ? JSON.parse(secret) : {}; } catch { sec = {}; }
  return { config: Object.fromEntries(Object.entries(config ?? {}).map(([k, v]) => [k, String(v ?? "")])), secret: sec };
}

// Stage, match and record. What one call cannot record (more than a few at once) the next calls do.
export async function addToInbox(gateway: number, records: GwRecord[], via: "notice" | "sync"): Promise<Added> {
  const db = finService();
  const total: Added = { imported: 0, errors: 0, skipped: 0, left: 0, review: 0 };
  let rows: GwRecord[] = records;
  for (let i = 0; i < 4; i++) {
    const { data, error } = await db.rpc("gateway_inbox_add", { p_gateway: gateway, p_rows: rows.slice(0, 1200), p_via: via });
    if (error) throw new Error(error.message);
    const d = data as Added;
    total.imported += d.imported; total.errors += d.errors; total.skipped += d.skipped; total.left = d.left; total.review = d.review;
    rows = [];
    if (!d.left) break;
  }
  return total;
}

export type SweepGateway = { gateway_id: number; provider: string; mode: string; config: Record<string, unknown>; secret: string | null; account_email: string | null; cursor: Cursor | null; from_date: string; to_date: string };
export type Step = { next: Cursor | null; imported: number; review: number; error?: string };

export async function sweepStep(g: SweepGateway): Promise<Step> {
  const db = finService();
  const save = (cursor: Cursor | null, note: string) => db.rpc("gateway_sweep_save", { p_gateway: g.gateway_id, p_cursor: cursor, p_note: note });
  try {
    const page = await fetchPayments(g.provider, parseKeys(g.config, g.secret), g.mode, g.from_date, g.to_date, g.cursor ?? {}, { email: g.account_email ?? "" });
    const added = await addToInbox(g.gateway_id, page.records, "sync");
    await save(page.next, page.note ?? (added.imported ? `${added.imported} recorded` : "Nothing was missing"));
    return { next: page.next, imported: added.imported, review: added.review };
  } catch (e) {
    const error = e instanceof GatewayError ? e.message : "The gateway's answer could not be read.";
    console.log("gateway sweep failed", g.gateway_id, g.provider, e instanceof Error ? e.message.slice(0, 200) : "");
    await save(null, error);
    return { next: null, imported: 0, review: 0, error };
  }
}

export const today = () => istDay(new Date().toISOString());
export const daysAgo = (n: number) => istDay(new Date(Date.now() - n * 864e5).toISOString());
