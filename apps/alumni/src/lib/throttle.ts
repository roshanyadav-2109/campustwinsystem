import "server-only";
import { headers } from "next/headers";
import { coreService } from "@/lib/auth/service";

// Lockout with growing back-off, kept in core.auth_throttle (shared by every Eternity product, server only).
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
}
/** Seconds still locked (0 = free to try). If the counter cannot be read the answer is "locked". */
export async function lockedFor(key: string): Promise<number> {
  const { data, error } = await coreService().rpc("auth_throttle_check", { p_key: key });
  return error ? 900 : Number(data ?? 0);
}
export async function failed(key: string, free = 5): Promise<void> {
  await coreService().rpc("auth_throttle_fail", { p_key: key, p_free: free });
}
