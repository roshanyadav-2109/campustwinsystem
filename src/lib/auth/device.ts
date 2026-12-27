import "server-only";
import { cookies, headers } from "next/headers";
import { coreClient } from "@/lib/auth/core-client";
import { DEVICE_COOKIE, DEVICE_OK_COOKIE, DEVICE_RECHECK_SECONDS, deviceHash, deviceProof } from "@/lib/auth/two-step";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { untyped } from "@/lib/comms-db";
import { netWhere } from "@/lib/net-where";

// Named devices (migration 0298; the shared tables and how another app uses them are described in its header).

/** "Chrome", "Windows" from a user-agent string. */
export function parseUa(ua: string | null | undefined): { browser: string | null; os: string | null } {
  const u = ua ?? "";
  const browser = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox\//.test(u) ? "Firefox"
    : /Chrome\/|CriOS/.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : null;
  const os = /Windows/.test(u) ? "Windows" : /Android/.test(u) ? "Android" : /iPhone|iPad|iPod/.test(u) ? "iOS" : /Mac OS X|Macintosh/.test(u) ? "macOS" : /CrOS/.test(u) ? "ChromeOS" : /Linux/.test(u) ? "Linux" : null;
  return { browser, os };
}

async function setCookie(name: string, value: string, maxAge: number) {
  const c = await cookies();
  const host = (await headers()).get("host");
  c.set(name, value, { httpOnly: true, secure: !(host ?? "").startsWith("localhost"), sameSite: "lax", path: "/", maxAge, domain: cookieDomainForHost(host) });
}

const randomKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return Buffer.from(b).toString("base64url");
};

/** This browser's device key: the cookie, or (route handlers and actions only) a new one set now. */
export async function deviceKey(create: boolean): Promise<string | null> {
  const existing = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (existing && /^[A-Za-z0-9_-]{20,80}$/.test(existing)) return existing;
  if (!create) return null;
  const key = randomKey();
  await setCookie(DEVICE_COOKIE, key, 5 * 365 * 86400);
  return key;
}

export async function currentDeviceHash(): Promise<string | null> {
  const k = await deviceKey(false);
  return k ? deviceHash(k) : null;
}

/** The name of this browser's device for this person (for the access log), or null. */
export async function currentDeviceName(userId: string): Promise<string | null> {
  try {
    const h = await currentDeviceHash();
    if (!h) return null;
    const { data } = await coreClient().rpc("device_name", { p_user: userId, p_key_hash: h });
    return (data as string | null) ?? null;
  } catch { return null; }
}

export type Registered = { deviceId: string; name: string | null; isNew: boolean; prompted: boolean };

/** Is this Supabase session still there (not deleted by a device sign-out)? */
export async function sessionAlive(sessionId: string): Promise<boolean> {
  const { data, error } = await coreClient().rpc("session_alive", { p_session: sessionId });
  return error ? true : !!data;   // a database hiccup never signs anyone out
}

/** Registers this browser for this session (device row, IP, browser, OS, city) and links the session to it. */
export async function registerDevice(userId: string, sessionId: string): Promise<Registered | null> {
  const key = await deviceKey(true);
  if (!key) return null;
  const h = await headers();
  const ua = h.get("user-agent");
  const { browser, os: plainOs } = parseUa(ua);
  // the phone's model where the browser shares it (Android Chrome: "SM-S911B"), kept with the system: "Android · SM-S911B"
  const model = (h.get("sec-ch-ua-model") ?? "").replace(/"/g, "").trim().slice(0, 40);
  const os = plainOs === "Android" && /^[\w .+-]{2,40}$/.test(model) ? `Android · ${model}` : plainOs;
  const { city, region } = (await netWhere()).loc; // the place Cloudflare gives for the address; no outside lookup
  const { data, error } = await coreClient().rpc("device_register", {
    p_user: userId, p_key_hash: await deviceHash(key), p_session: sessionId,
    p_ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, p_ua: ua,
    p_browser: browser, p_os: os, p_city: city ?? null, p_region: region ?? null,
  });
  if (error || !data) return null;
  const r = data as { device_id: string; name: string | null; is_new: boolean; prompted: boolean };
  return { deviceId: r.device_id, name: r.name, isNew: r.is_new, prompted: r.prompted };
}

/** The session's device is settled (named, or may skip): the proxy stops sending it to /device/check. */
export async function markDeviceOk(sessionId: string) {
  await setCookie(DEVICE_OK_COOKIE, await deviceProof(sessionId), DEVICE_RECHECK_SECONDS);
}

export type DeviceRow = { id: string; name: string | null; browser: string | null; os: string | null; ip: string | null; city: string | null; region: string | null; first_seen: string; last_seen: string; this: boolean; signed_in: number };
export async function devicesOf(userId: string, thisHash: string | null): Promise<DeviceRow[]> {
  const { data } = await coreClient().rpc("device_list", { p_user: userId, p_this: thisHash ?? "" });
  return ((data ?? []) as DeviceRow[]);
}

/** "Jaipur, Rajasthan"; one word where the city and the state are the same. */
export const placeOf = (w: { city?: string | null; region?: string | null }) => [...new Set([w.city, w.region].filter(Boolean))].join(", ") || null;

/** "My devices": the person's own devices with the place in words. The address itself never goes to the page. */
export type MyDevice = Omit<DeviceRow, "ip" | "city" | "region" | "signed_in"> & { place: string | null };
export async function myDeviceList(userId: string): Promise<MyDevice[]> {
  const [rows, now] = await Promise.all([devicesOf(userId, await currentDeviceHash()), netWhere()]);
  const nowPlace = placeOf(now.loc);
  // only what is signed in now: a device signed out, or whose sign-in ran out, has no session left
  return rows.filter((d) => d.this || d.signed_in > 0).map((d) => ({
    id: d.id, name: d.name, browser: d.browser, os: d.os, first_seen: d.first_seen, last_seen: d.last_seen, this: d.this,
    // this device is where the request comes from; one on the same address is in the same place
    place: (d.this || (!!d.ip && d.ip === now.ip) ? nowPlace : null) ?? placeOf(d),
  }));
}

/** A new device on a position login: an in-app notice to that login and to the head / IT coordinator (no email, no SMS). */
export async function noticeNewDevice(userId: string, deviceId: string, info: { browser: string | null; os: string | null }): Promise<void> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const { data: prof } = await admin.from("profile").select("school_id, staff_id, full_name").eq("id", userId).maybeSingle();
    if (!prof?.school_id) return;
    const h = await headers();
    const where = [info.browser, info.os].filter(Boolean).join(" on ") || "a browser";
    const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
    const near = placeOf((await netWhere()).loc);
    const detail = `${where}${near ? `, near ${near}` : ip ? `, IP ${ip}` : ""}`;
    const { data: heads } = await admin.from("staff" as never).select("id" as never).eq("school_id" as never, prof.school_id as never).or("role.eq.principal,erp_coordinator.eq.true").is("left_on" as never, null as never) as unknown as { data: { id: number }[] | null };
    const ids = new Set<number>((heads ?? []).map((s) => s.id));
    if (prof.staff_id) ids.add(prof.staff_id);
    for (const staffId of ids) {
      const own = staffId === prof.staff_id;
      await untyped(admin).schema("comms").from("notification" as never).insert({
        school_id: prof.school_id, staff_id: staffId, event_key: "new_device", title: own ? "A new device signed in to your login" : `New device on ${prof.full_name}'s login`,
        body: own ? `Your login was used from a new device: ${detail}. If this was not you, ask the head or IT coordinator to sign it out.` : `${prof.full_name}'s login was used from a new device: ${detail}. You can see and sign out devices from the person's record (Sign-in help).`,
        dedupe_key: `new_device:${deviceId}`,
      } as never);
    }
  } catch (e) { console.error("[device] notice", String(e).slice(0, 120)); }
}
