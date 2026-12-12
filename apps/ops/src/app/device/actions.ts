"use server";
import { cookies, headers } from "next/headers";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { clientIp, lockedFor, failed, cleared } from "@/lib/auth-gate";
import { deviceHash, newDeviceKey, KEY_RE } from "@/lib/device";
import { TABLET_COOKIE, TABLET_KIND_COOKIE, START, TABLET_TEXT as T, type TabletKind } from "@/lib/device-signin";

// Registered tablets (0986). Everything that decides is in the database (ops_dev_*, service role only); these actions carry the
// tablet's key and make the session. The office password is never typed here.
type R = { error?: string; go?: string; left?: number };

async function cookieOpts(maxAge: number) {
  const host = ((await headers()).get("host") ?? "").split(":")[0];
  return { httpOnly: true, secure: host !== "localhost", sameSite: "lax" as const, path: "/", maxAge };
}

/** Types the 6-digit code from the office once: the tablet gets its key. */
export async function enrolTablet(code: string): Promise<R> {
  const ip = await clientIp();
  if ((await lockedFor("devenrol:" + ip)) > 0) return { error: T.tooMany };
  const c = String(code ?? "").replace(/\D/g, "");
  if (c.length !== 6) return { error: T.code };
  const key = newDeviceKey();
  const ua = ((await headers()).get("user-agent") ?? "").slice(0, 200);
  const { data, error } = await serviceClient("public").rpc("ops_dev_enrol" as never, { p_code: c, p_key_hash: await deviceHash(key), p_ip: ip, p_ua: ua } as never);
  if (error || !(data as { ok?: boolean } | null)?.ok) { await failed("devenrol:" + ip, 5); return { error: T.code }; }
  await cleared("devenrol:" + ip);
  (await cookies()).set(TABLET_COOKIE, key, await cookieOpts(5 * 365 * 86400));
  return { go: "/device" };
}

const sidOf = (jwt: string): string => {
  try { return String(JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")).session_id ?? ""); } catch { return ""; }
};

/** A person taps their photo (and the 4 numbers, unless the institution does not ask for them). */
export async function tabletSignIn(staffId: number, pin: string | null): Promise<R> {
  const jar = await cookies();
  const key = jar.get(TABLET_COOKIE)?.value ?? "";
  if (!KEY_RE.test(key) || !Number.isInteger(staffId) || staffId <= 0) return { error: T.device };
  const ip = await clientIp();
  if ((await lockedFor("devsign:" + ip)) > 0) return { error: T.tooMany };
  const ua = ((await headers()).get("user-agent") ?? "").slice(0, 200);
  const svc = serviceClient("public");
  const { data, error } = await svc.rpc("ops_dev_signin" as never, { p_key_hash: await deviceHash(key), p_staff: staffId, p_pin: pin && /^[0-9]{4}$/.test(pin) ? pin : null, p_ip: ip, p_ua: ua } as never);
  const r = (data ?? {}) as { ok?: boolean; error?: string; left?: number; seconds?: number; user_id?: string; device_id?: string };
  if (error) return { error: T.generic };
  if (!r.ok) {
    if (r.error === "pin") { await failed("devsign:" + ip, 40); return { error: T.wrong(Number(r.left ?? 0)), left: Number(r.left ?? 0) }; }
    if (r.error === "locked") return { error: T.locked };
    if (r.error === "expired") return { error: T.expired };
    if (r.error === "no_pin") return { error: T.noPin };
    if (r.error === "wait") return { error: T.wait(Number(r.seconds ?? 300)) };
    if (r.error === "device") { jar.delete(TABLET_COOKIE); return { go: "/device" }; }
    return { error: T.person };
  }
  // the hidden login gets a short session: a one-time link made here and used here, never sent to anyone
  const admin = svc.auth.admin;
  const u = await admin.getUserById(r.user_id!);
  const email = u.data.user?.email;
  if (!email) return { error: T.generic };
  const link = await admin.generateLink({ type: "magiclink", email });
  const hashed = link.data?.properties?.hashed_token;
  if (!hashed) return { error: T.generic };
  const db = await createClient();
  const v = await db.auth.verifyOtp({ token_hash: hashed, type: "magiclink" });
  const token = v.data.session?.access_token;
  const sid = token ? sidOf(token) : "";
  if (v.error || !sid) return { error: T.generic };
  const { data: o } = await svc.rpc("ops_dev_session_open" as never, { p_device: r.device_id, p_staff: staffId, p_user: r.user_id, p_session: sid, p_ip: ip, p_ua: ua } as never);
  const open = (o ?? {}) as { ok?: boolean; kind?: TabletKind };
  if (!open.ok || !open.kind) { await db.auth.signOut({ scope: "local" }); return { error: T.person }; }
  jar.set(TABLET_KIND_COOKIE, open.kind, await cookieOpts(5 * 365 * 86400));
  return { go: START[open.kind] ?? "/device" };
}

/** End shift (button, or the screen locked itself after the idle time). */
export async function endShift(reason: "shift" | "idle" = "shift"): Promise<R> {
  const db = await createClient();
  await db.rpc("ops_dev_end_mine" as never, { p_reason: reason === "idle" ? "idle" : "end of shift" } as never);
  await db.auth.signOut({ scope: "local" });
  return { go: "/device" };
}
