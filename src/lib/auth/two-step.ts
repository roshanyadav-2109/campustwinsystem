// Second step for email + password sign-ins (no server-only import: the proxy uses it too).
//
// Rule, the same in the proxy, the server helpers and (0291) the database:
//   a session signed in with a PASSWORD must have passed a second step before it reaches any data. It has when
//     * its token says aal2 (an authenticator-app code was verified: Supabase's own factor), or
//     * it carries our signed cookie for this very Supabase session (a passkey was verified; the same fact is in
//       core.second_step_done for the database).
//   Google / Microsoft sessions (amr method oauth) are never asked: the provider's own 2-step protects them.

export const SECOND_STEP_COOKIE = "ct_2s";   // proof for a session: "<session id>.<expiry>.<signature>"
export const CHALLENGE_COOKIE = "ct_wa";     // a passkey challenge in flight: "<json b64url>.<signature>"

export type Claims = {
  sub?: string; exp?: number; aal?: string; session_id?: string; email?: string;
  amr?: { method?: string }[];
};

/** The claims of an access token, read without checking the signature (the proxy and Supabase check it). */
export function decodeClaims(token: string | null | undefined): Claims | null {
  if (!token) return null;
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as Claims;
  } catch { return null; }
}

/** Signed in with a password (as opposed to Google / Microsoft)? */
export const isPasswordSession = (c: Claims | null) => !!c?.amr?.some((a) => a?.method === "password");

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return new TextDecoder().decode(Uint8Array.from(atob(b64 + "===".slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0)));
};
const keys = new Map<string, Promise<CryptoKey>>();
function hmacKey(): Promise<CryptoKey> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey("raw", enc.encode("eternity-2step:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keys.set(secret, k);
  }
  return k;
}
async function sign(message: string): Promise<string> {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(message)));
}
async function check(message: string, sig: string): Promise<boolean> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const want = await sign(message);
  if (want.length !== sig.length) return false;
  let d = 0;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}

/** The cookie value that proves this session passed a passkey check. */
export async function makeProof(sessionId: string, days = 30): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  return `${sessionId}.${exp}.${await sign(`${sessionId}.${exp}`)}`;
}
const proofCache = new Map<string, number>();
async function proofOk(value: string | undefined, sessionId: string | undefined): Promise<boolean> {
  if (!value || !sessionId) return false;
  const [sid, exp, sig] = value.split(".");
  if (sid !== sessionId || !sig || Number(exp) < Date.now() / 1000) return false;
  const hit = proofCache.get(value);
  if (hit && hit > Date.now() / 1000) return true;
  if (!(await check(`${sid}.${exp}`, sig))) return false;
  if (proofCache.size >= 500) proofCache.clear();
  proofCache.set(value, Number(exp));
  return true;
}

/** Does this cookie value prove that this very session passed a second step (a passkey)? */
export const stepProofValid = (proof: string | undefined, sessionId: string | undefined) => proofOk(proof, sessionId);

/** Is a second step still owed? `token` is the session's access token, `proof` the value of SECOND_STEP_COOKIE. */
export async function secondStepPending(token: string | null | undefined, proof?: string): Promise<boolean> {
  const c = decodeClaims(token);
  if (!c || !isPasswordSession(c) || c.aal === "aal2") return false;
  return !(await proofOk(proof, c.session_id));
}

/** A signed, expiring value for a short-lived cookie (the passkey challenge). */
export async function sealValue(data: Record<string, unknown>, seconds = 300): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ ...data, e: Math.floor(Date.now() / 1000) + seconds })));
  return `${body}.${await sign(body)}`;
}
export async function openValue<T = Record<string, unknown>>(value: string | undefined): Promise<T | null> {
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig || !(await check(body, sig))) return null;
  try {
    const o = JSON.parse(unb64(body)) as { e?: number };
    return typeof o.e === "number" && o.e > Date.now() / 1000 ? (o as T) : null;
  } catch { return null; }
}

// Passwords: at least 10 characters, not an obvious one, not the email.
const COMMON = new Set(["password", "password1", "password12", "password123", "passw0rd123", "1234567890", "12345678910", "qwertyuiop", "qwerty12345", "1q2w3e4r5t", "iloveyou123", "welcome123", "welcome1234", "admin12345", "administrator", "letmein1234", "abc1234567", "abcd123456", "0123456789", "9876543210", "campustwin", "campustwin1", "campustwin123", "school12345", "school@123", "changeme123", "p@ssword123", "password@123", "india@12345", "india12345", "123456789a", "a123456789", "qwerty@123", "welcome@123"]);
export function passwordProblem(pw: string, email?: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 128) return "Use at most 128 characters.";
  const low = pw.toLowerCase();
  if (COMMON.has(low) || /^(.)\1+$/.test(pw) || /^(0123456789|1234567890|abcdefghij)/.test(low)) return "That password is too easy to guess. Pick another.";
  const local = (email ?? "").toLowerCase().split("@")[0];
  if (email && (low === email.toLowerCase() || (local.length >= 5 && low.includes(local)))) return "The password should not contain your email.";
  return null;
}

// ---------------------------------------------------------------- named devices (0298)
export const DEVICE_COOKIE = "ct_dev";      // this browser's random key (long-lived); the database sees only its SHA-256
export const DEVICE_OK_COOKIE = "ct_dvs";   // "this session's device is registered (and named, or may skip)": sealed, bound to the session

/** Has this session's device been registered and named (or skipped)? `proof` is the value of DEVICE_OK_COOKIE. */
export async function deviceOk(proof: string | undefined, sessionId: string | undefined): Promise<boolean> {
  if (!proof || !sessionId) return false;
  const o = await openValue<{ s?: string }>(proof);
  return !!o && o.s === sessionId;
}
// 10 minutes: the page load after that re-checks the device, and that the session still exists (a device signed out
// from another place has its session deleted; its access token alone would work for up to an hour more)
export const DEVICE_RECHECK_SECONDS = 600;
export const deviceProof = (sessionId: string) => sealValue({ s: sessionId }, DEVICE_RECHECK_SECONDS);

/** Lowercase hex SHA-256 of the device cookie: what the database stores and the x-campustwin-device header carries. */
const hashes = new Map<string, string>();
export async function deviceHash(key: string): Promise<string> {
  let h = hashes.get(key);
  if (!h) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(key)));
    h = [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (hashes.size >= 200) hashes.clear();
    hashes.set(key, h);
  }
  return h;
}
