import "server-only";
import { createClient } from "@supabase/supabase-js";

// Server-only client for the payment functions that only the Worker may call
// (gateway keys, recording a proven payment). Never used for reading alumni data.
export function payService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { db: { schema: "alum" }, auth: { autoRefreshToken: false, persistSession: false } });
}

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

/** Loosely typed rpc until database.types.ts is regenerated. */
export async function rpc<T>(db: unknown, fn: string, args: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null }> {
  const r = await (db as Rpc).rpc(fn, args);
  return { data: (r.data as T) ?? null, error: r.error?.message ?? null };
}
