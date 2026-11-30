"use server";
import { cookies, headers } from "next/headers";
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { RegistrationResponseJSON, AuthenticationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { createClient, cookieDomainForHost } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { lockedFor, failed, cleared, waitText } from "@/lib/auth-gate";
import { PROOF_COOKIE, claimInfo, makeProof, proofValid, sign } from "@/lib/second-step";

// Passkeys (WebAuthn) as the second step after a password. Hosted Supabase cannot do passkey MFA itself, so the
// credentials live in core.passkey (shared by every Eternity product) and a passed check is recorded two ways:
//   * core.second_step_done: a row tied to this Supabase session (dies with the session), which row security reads;
//   * the et_2s cookie: an httpOnly, signed cookie tied to the same session and person, which the proxy and pages
//     read without a database call.
// The relying-party id is the base domain (campustwin.org), so one passkey works on every *.campustwin.org site.

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const CHALLENGE_COOKIE = "et_pk";
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Who = NonNullable<Awaited<ReturnType<typeof who>>>;

async function who() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const claims = data?.claims as Record<string, unknown> | undefined;
  const i = claimInfo(claims);
  if (!i.userId || !i.sessionId) return null;
  return { db, claims, ...i, email: (claims?.email as string | undefined) ?? i.userId };
}

async function rp() {
  const host = ((await headers()).get("host") ?? "").toLowerCase();
  const name = host.split(":")[0];
  if (name === "localhost") return { rpID: "localhost", origin: `http://${host}`, host };
  if (name === BASE || name.endsWith("." + BASE)) return { rpID: BASE, origin: `https://${name}`, host };
  return null;
}

async function methodsOf(userId: string): Promise<{ totp: number; passkeys: number; codes: number }> {
  const { data } = await serviceClient("core").rpc("second_step_methods" as never, { p_user: userId } as never);
  const m = (data ?? {}) as { totp?: number; passkeys?: number; codes?: number };
  return { totp: Number(m.totp ?? 0), passkeys: Number(m.passkeys ?? 0), codes: Number(m.codes ?? 0) };
}

async function setChallenge(kind: "reg" | "auth", challenge: string, sessionId: string) {
  const exp = Math.floor(Date.now() / 1000) + 300;
  const body = `${kind}.${challenge}.${sessionId}.${exp}`;
  (await cookies()).set(CHALLENGE_COOKIE, `${body}.${await sign(body)}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 300 });
}
async function takeChallenge(kind: "reg" | "auth", sessionId: string): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(CHALLENGE_COOKIE)?.value;
  jar.delete(CHALLENGE_COOKIE);
  if (!v) return null;
  const i = v.lastIndexOf(".");
  const body = v.slice(0, i);
  const [k, challenge, sid, exp] = body.split(".");
  if (k !== kind || sid !== sessionId || Number(exp) < Date.now() / 1000) return null;
  return (await sign(body)) === v.slice(i + 1) ? challenge : null;
}

async function passed(w: Who, method: string) {
  const { data } = await serviceClient("core").rpc("second_step_mark" as never, { p_session: w.sessionId, p_user: w.userId, p_method: method } as never);
  if (data !== true) throw new Error("mark");
  const proof = await makeProof(w.sessionId, w.userId);
  if (!proof) throw new Error("proof");
  const host = (await headers()).get("host");
  const domain = cookieDomainForHost(host);
  (await cookies()).set(PROOF_COOKIE, proof, { httpOnly: true, secure: host?.split(":")[0] !== "localhost", sameSite: "lax", path: "/", maxAge: 14 * 86400, ...(domain ? { domain } : {}) });
}

/** Whether this session may change second steps: nothing is set up yet, or it has already passed one. */
async function mayChange(w: Who): Promise<boolean> {
  const m = await methodsOf(w.userId);
  if (m.totp + m.passkeys === 0) return true;
  return w.aal2 || w.oauth || w.demo || (await proofValid((await cookies()).get(PROOF_COOKIE)?.value, w.sessionId, w.userId));
}

// ------------------------------------------------------------ passkey: set up
export async function beginPasskeyRegistration(): Promise<Result<{ options: unknown }>> {
  const w = await who();
  const r = await rp();
  if (!w) return { ok: false, error: "Please sign in again." };
  if (!r) return { ok: false, error: "Passkeys work on campustwin.org addresses. Use an authenticator app here." };
  if (w.demo) return { ok: false, error: "Demo logins do not need a second step." };
  if (!(await mayChange(w))) return { ok: false, error: "Finish your second step first." };
  const { data: existing } = await serviceClient("core").from("passkey" as never).select("credential_id, transports").eq("user_id", w.userId);
  const options = await generateRegistrationOptions({
    rpName: "Eternity", rpID: r.rpID, userName: w.email, userDisplayName: w.email, userID: new TextEncoder().encode(w.userId),
    attestationType: "none", timeout: 120000,
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
    excludeCredentials: ((existing ?? []) as unknown as { credential_id: string; transports: string[] }[]).map((k) => ({ id: k.credential_id, transports: k.transports as never })),
  });
  await setChallenge("reg", options.challenge, w.sessionId);
  return { ok: true, options };
}

export async function finishPasskeyRegistration(response: RegistrationResponseJSON, name: string): Promise<Result> {
  const w = await who();
  const r = await rp();
  if (!w || !r) return { ok: false, error: "Please sign in again." };
  if (w.demo || !(await mayChange(w))) return { ok: false, error: "Finish your second step first." };
  const challenge = await takeChallenge("reg", w.sessionId);
  if (!challenge) return { ok: false, error: "That took too long. Please try again." };
  try {
    const v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: r.origin, expectedRPID: r.rpID, requireUserVerification: false });
    if (!v.verified || !v.registrationInfo) return { ok: false, error: "The passkey could not be checked. Please try again." };
    const c = v.registrationInfo.credential;
    const { error } = await serviceClient("core").from("passkey" as never).insert({
      user_id: w.userId, credential_id: c.id, public_key: isoBase64URL.fromBuffer(c.publicKey), counter: c.counter,
      transports: c.transports ?? [], device_type: v.registrationInfo.credentialDeviceType, backed_up: v.registrationInfo.credentialBackedUp,
      name: name.trim().slice(0, 60) || "Passkey",
    } as never);
    if (error) return { ok: false, error: "The passkey could not be saved. Please try again." };
    await passed(w, "passkey");
    return { ok: true };
  } catch {
    return { ok: false, error: "The passkey could not be checked. Please try again." };
  }
}

// ------------------------------------------------------------ passkey: check at sign-in
export async function beginPasskeyCheck(): Promise<Result<{ options: unknown }>> {
  const w = await who();
  const r = await rp();
  if (!w || !r) return { ok: false, error: "Please sign in again." };
  const wait = await lockedFor("pk:" + w.userId);
  if (wait > 0) return { ok: false, error: waitText(wait) };
  const { data } = await serviceClient("core").from("passkey" as never).select("credential_id, transports").eq("user_id", w.userId);
  const keys = (data ?? []) as unknown as { credential_id: string; transports: string[] }[];
  if (!keys.length) return { ok: false, error: "No passkey is set up for this login." };
  const options = await generateAuthenticationOptions({
    rpID: r.rpID, userVerification: "preferred", timeout: 120000,
    allowCredentials: keys.map((k) => ({ id: k.credential_id, transports: k.transports as never })),
  });
  await setChallenge("auth", options.challenge, w.sessionId);
  return { ok: true, options };
}

export async function finishPasskeyCheck(response: AuthenticationResponseJSON): Promise<Result> {
  const w = await who();
  const r = await rp();
  if (!w || !r) return { ok: false, error: "Please sign in again." };
  const wait = await lockedFor("pk:" + w.userId);
  if (wait > 0) return { ok: false, error: waitText(wait) };
  const challenge = await takeChallenge("auth", w.sessionId);
  if (!challenge) return { ok: false, error: "That took too long. Please try again." };
  const core = serviceClient("core");
  // only this person's own passkeys count
  const { data } = await core.from("passkey" as never).select("id, credential_id, public_key, counter, transports").eq("user_id", w.userId).eq("credential_id", response.id).maybeSingle();
  const k = data as unknown as { id: string; credential_id: string; public_key: string; counter: number; transports: string[] } | null;
  if (!k) { await failed("pk:" + w.userId); return { ok: false, error: "That passkey is not set up for this login." }; }
  try {
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: challenge, expectedOrigin: r.origin, expectedRPID: r.rpID, requireUserVerification: false,
      credential: { id: k.credential_id, publicKey: isoBase64URL.toBuffer(k.public_key), counter: Number(k.counter), transports: k.transports as never },
    });
    if (!v.verified) { await failed("pk:" + w.userId); return { ok: false, error: "The passkey did not check out. Please try again." }; }
    await core.from("passkey" as never).update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() } as never).eq("id", k.id);
    await cleared("pk:" + w.userId);
    await passed(w, "passkey");
    return { ok: true };
  } catch {
    await failed("pk:" + w.userId);
    return { ok: false, error: "The passkey did not check out. Please try again." };
  }
}

// ------------------------------------------------------------ backup codes
/** 10 one-time codes, shown once. The database allows it only for a session that has passed a second step. */
export async function issueBackupCodes(): Promise<Result<{ codes: string[] }>> {
  const w = await who();
  if (!w) return { ok: false, error: "Please sign in again." };
  const { data, error } = await w.db.schema("public" as never).rpc("mfa_backup_issue" as never);
  if (error || !Array.isArray(data)) return { ok: false, error: "The backup codes could not be made. Finish your second step first." };
  return { ok: true, codes: data as string[] };
}

/** Lost device: a good backup code removes the person's second steps, so they set up a new one straight away. */
export async function useBackupCode(code: string): Promise<Result> {
  const w = await who();
  if (!w) return { ok: false, error: "Please sign in again." };
  const { data, error } = await w.db.schema("public" as never).rpc("mfa_backup_use" as never, { p_code: code.slice(0, 40) } as never);
  if (error) return { ok: false, error: /too many/i.test(error.message) ? "Too many tries. Please wait a while and try again." : "That code did not work." };
  if (data !== true) return { ok: false, error: "That code did not work." };
  const domain = cookieDomainForHost((await headers()).get("host"));
  (await cookies()).set(PROOF_COOKIE, "", { path: "/", maxAge: 0, ...(domain ? { domain } : {}) });
  return { ok: true };
}
