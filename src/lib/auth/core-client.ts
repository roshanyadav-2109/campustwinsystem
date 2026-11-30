import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { rawFetch } from "@/lib/supabase/raw-fetch";

// The service-role client on the core schema (passkeys, backup codes, throttle, set-password links). Server only.
function make() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(SUPABASE_URL, key, { auth: { autoRefreshToken: false, persistSession: false }, db: { schema: "core" }, global: { fetch: rawFetch } });
}
let core: ReturnType<typeof make> | null = null;
export function coreClient() { return (core ??= make()); }

/** Seconds a key is still locked for (0 = free). Keys: "pw:<email>", "pk:<user>", "totp:<user>", "bk:<user>". */
export async function lockedFor(key: string): Promise<number> {
  const { data } = await coreClient().rpc("auth_throttle_check", { p_key: key });
  return Number(data ?? 0);
}
export async function failedTry(key: string, free = 5): Promise<number> {
  const { data } = await coreClient().rpc("auth_throttle_fail", { p_key: key, p_free: free });
  return Number(data ?? 0);
}
export async function clearTries(key: string): Promise<void> { await coreClient().rpc("auth_throttle_clear", { p_key: key }); }
export const waitText = (s: number) => (s >= 3600 ? `${Math.ceil(s / 3600)} hours` : s >= 90 ? `${Math.ceil(s / 60)} minutes` : "a minute");
