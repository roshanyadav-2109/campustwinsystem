import "server-only";
import { headers } from "next/headers";
import { serviceClient } from "@/lib/service";

// Lockout with growing back-off, kept in core.auth_throttle (shared by every Eternity product, server only):
// after `free` wrong tries the key is locked for 15 minutes, doubling each time up to 6 hours.
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
}

/** Seconds still locked (0 = free to try). If the counter cannot be read the answer is "locked". */
export async function lockedFor(key: string): Promise<number> {
  const { data, error } = await serviceClient("core").rpc("auth_throttle_check" as never, { p_key: key } as never);
  return error ? 900 : Number(data ?? 0);
}
export async function failed(key: string, free = 5): Promise<void> {
  await serviceClient("core").rpc("auth_throttle_fail" as never, { p_key: key, p_free: free } as never);
}
export async function cleared(key: string): Promise<void> {
  await serviceClient("core").rpc("auth_throttle_clear" as never, { p_key: key } as never);
}
export const waitText = (s: number) => `Too many tries. Please wait ${Math.max(1, Math.ceil(s / 60))} minutes and try again.`;
