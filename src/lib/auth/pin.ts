import "server-only";
import { cookies, headers } from "next/headers";
import { coreClient } from "@/lib/auth/core-client";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { isConsoleEmail, isOwnerEmail } from "@/lib/owner";
import { slugFromHost } from "@/lib/host-slug";
import { decodeClaims, openValue, sealValue } from "@/lib/auth/two-step";
import { parseUa } from "@/lib/auth/device";
import { currentPerson, usableMethods, type Person } from "@/lib/auth/second-step";

// Email + 6-digit PIN for institution people (owner, 25 Dec 2026; migration 1062).
//  * The PIN lives in core.sign_in_pin as a bcrypt hash, never as the Supabase password (GoTrue would let anyone try it
//    against its own /token with no per-account lock and no device check). Setting a PIN replaces the password with a
//    random one, so the old password stops working.
//  * 5 wrong PINs lock PIN sign-in for that login for 15 minutes (core.pin_check), on top of the per-connection RL_SIGNIN limit.
//  * A browser we don't know for that login must be confirmed once with Google or Microsoft (verified email = the login's
//    email); it is then remembered on its core.device row (pin_trusted_at), listed in My devices, forgotten when signed out.
//    The browser is known by its device cookie (ct_dev: 256 random bits, httpOnly; the database keeps only its SHA-256).
//  * The session itself is opened like "Sign in with fingerprint": a one-time token made and used on the server.
// Eternity console logins keep password + second step; office position logins use the PIN too but never a fingerprint.

/** The pending device confirmation (sealed, 10 minutes): who typed a right PIN, on which browser, for which email. */
/** Set after "First time here?" / "Forgot your PIN?": the person must choose a PIN before using CampusTwin. */
export const PIN_DUE_COOKIE = "ct_pin_due";
export const PIN_PENDING_COOKIE = "ct_pc";
export type PinPending = { u: string; e: string; k: string; x: "pin" };
export const DEVICE_UNCONFIRMED_TEXT = "We couldn't confirm this device. Ask your office for help.";
// Email-code fallback (later, once the owner picks an email provider): /login/device offers "Send a code to my email"; a right
// code calls trustPinDevice(pending.u, pending.k, "email") and openPinSession(pending.u, pending.e). Nothing is sent today.
export const EMAIL_CODE_CONFIRM = false;

/** Why a PIN is refused, in plain words (null = fine). The same rules as core.pin_problem, so the form answers at once. */
export function pinProblem(pin: string): string | null {
  if (!/^[0-9]{6}$/.test(pin)) return "Use exactly 6 digits.";
  const d = [...pin].map(Number);
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1), down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  if (up || down || pin === pin[0].repeat(6) || pin === pin.slice(0, 2).repeat(3) || pin === pin.slice(0, 3).repeat(2)) return "That PIN is too easy to guess. Pick another.";
  return null;
}

/** Our own team (owner, support, console members): they keep password + second step everywhere. */
export async function isEternityStaff(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  return !!e && ((await isOwnerEmail(e)) || (await isConsoleEmail(e)));
}
export async function onConsoleHost(): Promise<boolean> { return slugFromHost((await headers()).get("host")) === "console"; }

/** A login that belongs to someone at an institution (a membership, or a profile at a school or university). */
export async function isSchoolLogin(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  const [{ data: ms }, { data: prof }] = await Promise.all([
    admin.from("person_membership" as never).select("user_id").eq("user_id", userId).limit(1),
    admin.from("profile").select("school_id, university_id").eq("id", userId).maybeSingle(),
  ]);
  const p = prof as { school_id: number | null; university_id: number | null } | null;
  return !!(ms as unknown[] | null)?.length || !!p?.school_id || !!p?.university_id;
}

export async function pinState(userId: string): Promise<{ hasPin: boolean; hasPassword: boolean }> {
  const { data } = await coreClient().rpc("pin_state" as never, { p_user: userId } as never);
  const s = (data ?? {}) as { has_pin?: boolean; has_password?: boolean };
  return { hasPin: !!s.has_pin, hasPassword: !!s.has_password };
}

/** Is this browser (SHA-256 of its device cookie) confirmed for PIN sign-in on this login? */
export async function pinDeviceTrusted(userId: string, keyHash: string): Promise<boolean> {
  const { data, error } = await coreClient().rpc("pin_device_trusted" as never, { p_user: userId, p_key_hash: keyHash } as never);
  return !error && data === true;
}
/** Remember this browser for PIN sign-in on this login. `via`: google, microsoft, pin_set, ... */
export async function trustPinDevice(userId: string, keyHash: string, via: string, ua?: string | null): Promise<boolean> {
  const { browser, os } = parseUa(ua);
  const { data, error } = await coreClient().rpc("pin_device_trust" as never, { p_user: userId, p_key_hash: keyHash, p_via: via, p_ua: ua ?? null, p_browser: browser, p_os: os } as never);
  return !error && data === true;
}

export async function setPendingConfirm(p: Omit<PinPending, "x">): Promise<void> {
  const host = (await headers()).get("host");
  (await cookies()).set(PIN_PENDING_COOKIE, await sealValue({ ...p, x: "pin" }, 600), {
    httpOnly: true, secure: !(host ?? "").startsWith("localhost"), sameSite: "lax", path: "/", maxAge: 600, domain: cookieDomainForHost(host),
  });
}
/** A sealed pending confirmation, checked (signature, expiry, shape). */
export async function readPending(value: string | undefined | null): Promise<PinPending | null> {
  const o = await openValue<PinPending>(value ?? undefined);
  return o && o.x === "pin" && typeof o.u === "string" && typeof o.e === "string" && /^[0-9a-f]{64}$/.test(String(o.k)) ? o : null;
}

/** Opens a real Supabase session for this login in this request (as "Sign in with fingerprint" does): a one-time magic-link
 *  token is made (nothing is emailed) and used at once, so it never reaches the browser. Returns the session id, or null. */
export async function openOtpSession(userId: string, email: string, tag: string): Promise<{ sessionId: string } | null> {
  const admin = createAdminClient();
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkErr || !tokenHash) { console.error(`[${tag}] link`, linkErr?.status, String(linkErr?.message ?? "").slice(0, 80)); return null; }
  const supabase = await createAuthClient();
  const { data: s, error: otpErr } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (otpErr || s.user?.id !== userId || !s.session) {
    await supabase.auth.signOut();
    console.error(`[${tag}] session`, otpErr?.status, String(otpErr?.message ?? "").slice(0, 80));
    return null;
  }
  const sessionId = decodeClaims(s.session.access_token)?.session_id;
  if (!sessionId) { await supabase.auth.signOut(); return null; }
  return { sessionId };
}

/** Records the PIN sign-in for the session (core.second_step_done, method "pin", and the signed cookie), as a fingerprint
 *  sign-in does; signs the session out again if that fails. */
export async function markPinSession(userId: string, sessionId: string): Promise<boolean> {
  const { markDone } = await import("@/lib/auth/passkey");
  if (await markDone({ id: userId, sessionId }, "pin")) return true;
  await (await createAuthClient()).auth.signOut();
  return false;
}

/** Who may set a PIN here: an institution person (never our own team, never on the console) who is signed in, or whose old
 *  password session has no second step set up (that one sets the PIN, then signs in again with it). */
export async function pinSetter(): Promise<{ p: Person; signedIn: boolean } | null> {
  const p = await currentPerson();
  if (!p || p.console || (await onConsoleHost()) || (await isEternityStaff(p.email)) || !(await isSchoolLogin(p.id))) return null;
  if (p.done) return { p, signedIn: true };
  if (!p.password) return null;
  const m = await usableMethods(p.id);
  return m.totp + m.passkeys === 0 ? { p, signedIn: false } : null;
}
