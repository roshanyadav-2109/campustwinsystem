import "server-only";
import { cookies, headers } from "next/headers";
import { serviceClient } from "@/lib/service";
import { cookieDomainForHost } from "@/lib/supabase";
import { DEVICE_COOKIE, DEVICE_OK_COOKIE, KEY_RE, deviceHash, makeDeviceOk } from "@/lib/device";

export type Device = {
  id: string; name: string | null; browser: string | null; os: string | null; ip: string | null; city: string | null; region: string | null;
  first_seen: string; last_seen: string; this: boolean; signed_in: number;
};

/** SHA-256 of this browser's device cookie (null if it has none yet). */
export async function thisDeviceHash(): Promise<string | null> {
  const v = (await cookies()).get(DEVICE_COOKIE)?.value ?? "";
  return KEY_RE.test(v) ? deviceHash(v) : null;
}

export async function devicesOf(userId: string, thisHash: string | null): Promise<Device[]> {
  const { data } = await serviceClient("core").rpc("device_list" as never, { p_user: userId, p_this: thisHash } as never);
  return (Array.isArray(data) ? data : []) as Device[];
}

/** Remember, for this session, that the device is known and named (what the proxy otherwise checks with a database call). */
export async function markDeviceOk(sessionId: string, hash: string) {
  const ok = await makeDeviceOk(sessionId, hash);
  if (!ok) return;
  const host = (await headers()).get("host");
  const domain = cookieDomainForHost(host);
  (await cookies()).set(DEVICE_OK_COOKIE, ok, { httpOnly: true, secure: host?.split(":")[0] !== "localhost", sameSite: "lax", path: "/", maxAge: 30 * 86400, ...(domain ? { domain } : {}) });
}

export const whenIn = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
export const placeOf = (d: Pick<Device, "ip" | "city" | "region">) => [d.city, d.region].filter(Boolean).join(", ");
