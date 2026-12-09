import "server-only";
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { cookies, headers } from "next/headers";
import { coreClient } from "@/lib/auth/core-client";
import { CHALLENGE_COOKIE, SECOND_STEP_COOKIE, makeProof, openValue, sealValue } from "@/lib/auth/two-step";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { customHost } from "@/lib/web-address";

// Passkeys (WebAuthn) as the second step and for "Sign in with fingerprint" (the UI never says "passkey"). Hosted Supabase cannot do WebAuthn MFA, so credentials are ours:
// core.passkey holds them; a passed check is recorded for the Supabase session in core.second_step_done (what the
// database reads, 0291) and in a signed httpOnly cookie bound to that session (what the proxy reads).
// The relying-party id is the base domain, so one passkey works on every *.campustwin.org address.
// The challenge of a ceremony in flight rides in a short-lived signed cookie and is also stored once on the server (0388).

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const NAME = "CampusTwin";

type Where = { rpID: string; origin: string };
// Only our own addresses (https on the base domain) and localhost (development) may run a ceremony.
async function where(): Promise<Where | null> {
  const h = await headers();
  const host = (h.get("host") ?? "").split(":")[0].toLowerCase();
  const origin = h.get("origin");
  if (host === BASE || host.endsWith("." + BASE)) return origin === `https://${h.get("host")}` ? { rpID: BASE, origin } : null;
  if (host === "localhost") return origin === `http://${h.get("host")}` ? { rpID: "localhost", origin } : null;
  // an institution's own address (0901): its passkeys belong to that address (ones made on campustwin.org do not work there)
  if ((await customHost(host))?.product === "campustwin") return origin === `https://${host}` ? { rpID: host, origin } : null;
  return null;
}

async function setCookie(name: string, value: string, maxAge: number) {
  const c = await cookies();
  const h = await headers();
  const host = h.get("host");
  c.set(name, value, { httpOnly: true, secure: !(host ?? "").startsWith("localhost"), sameSite: "lax", path: "/", maxAge, domain: cookieDomainForHost(host) });
}
// The challenge of a ceremony is also kept on the server and can be used once (0388), so a captured answer cannot be replayed.
async function keepChallenge(challenge: string) { await coreClient().rpc("passkey_challenge_issue" as never, { p_challenge: challenge } as never); }
async function consumeChallenge(challenge: string): Promise<boolean> {
  const { data, error } = await coreClient().rpc("passkey_challenge_use" as never, { p_challenge: challenge } as never);
  return !error && data === true;
}

export async function clearProof() {
  const c = await cookies();
  c.set(SECOND_STEP_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0, domain: cookieDomainForHost((await headers()).get("host")) });
}
const toBytes = (s: string) => new TextEncoder().encode(s);
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

/** What this person has set up: authenticator apps, passkeys, unused backup codes. */
export async function methodsOf(userId: string): Promise<{ totp: number; passkeys: number; codes: number }> {
  const { data } = await coreClient().rpc("second_step_methods", { p_user: userId });
  const m = (data ?? {}) as { totp?: number; passkeys?: number; codes?: number };
  return { totp: Number(m.totp ?? 0), passkeys: Number(m.passkeys ?? 0), codes: Number(m.codes ?? 0) };
}

export async function registrationOptions(user: { id: string; email: string }) {
  const w = await where();
  if (!w) throw new Error("Fingerprint sign-in works on the CampusTwin website only.");
  const { data: existing } = await coreClient().from("passkey").select("credential_id, transports").eq("user_id", user.id);
  const options = await generateRegistrationOptions({
    rpName: NAME, rpID: w.rpID, userName: user.email, userID: toBytes(user.id), attestationType: "none",
    excludeCredentials: (existing ?? []).map((k) => ({ id: k.credential_id as string, transports: (k.transports ?? undefined) as never })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await keepChallenge(options.challenge);
  await setCookie(CHALLENGE_COOKIE, await sealValue({ c: options.challenge, u: user.id, p: "reg" }), 300);
  return options;
}

export async function verifyRegistration(user: { id: string; sessionId: string }, response: RegistrationResponseJSON, name: string): Promise<boolean> {
  const w = await where();
  const ch = await openValue<{ c: string; u: string; p: string }>((await cookies()).get(CHALLENGE_COOKIE)?.value);
  if (!w || !ch || ch.u !== user.id || ch.p !== "reg") return false;
  if (!(await consumeChallenge(ch.c))) return false;
  let v;
  try { v = await verifyRegistrationResponse({ response, expectedChallenge: ch.c, expectedOrigin: w.origin, expectedRPID: w.rpID, requireUserVerification: true }); } catch { return false; }
  if (!v.verified) return false;
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  const { error } = await coreClient().from("passkey").insert({
    user_id: user.id, credential_id: credential.id, public_key: Buffer.from(credential.publicKey).toString("base64url"), counter: credential.counter,
    transports: (response.response.transports ?? []) as string[], device_type: credentialDeviceType, backed_up: credentialBackedUp, name: name.trim().slice(0, 60) || "Fingerprint or face",
  });
  (await cookies()).delete(CHALLENGE_COOKIE);
  return !error;
}

export async function authenticationOptions(user: { id: string }) {
  const w = await where();
  if (!w) throw new Error("Fingerprint sign-in works on the CampusTwin website only.");
  const { data } = await coreClient().from("passkey").select("credential_id, transports").eq("user_id", user.id);
  if (!data?.length) return null;
  const options = await generateAuthenticationOptions({
    rpID: w.rpID, userVerification: "required",
    allowCredentials: data.map((k) => ({ id: k.credential_id as string, transports: (k.transports ?? undefined) as never })),
  });
  await keepChallenge(options.challenge);
  await setCookie(CHALLENGE_COOKIE, await sealValue({ c: options.challenge, u: user.id, p: "auth" }), 300);
  return options;
}

/** Checks the assertion; on success records the second step for this session (database and cookie). */
export async function verifyAuthentication(user: { id: string; sessionId: string }, response: AuthenticationResponseJSON): Promise<boolean> {
  const w = await where();
  const ch = await openValue<{ c: string; u: string; p: string }>((await cookies()).get(CHALLENGE_COOKIE)?.value);
  if (!w || !ch || ch.u !== user.id || ch.p !== "auth") return false;
  if (!(await consumeChallenge(ch.c))) return false;
  const { data: k } = await coreClient().from("passkey").select("id, public_key, counter, transports").eq("user_id", user.id).eq("credential_id", response.id).maybeSingle();
  if (!k) return false;
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.c, expectedOrigin: w.origin, expectedRPID: w.rpID, requireUserVerification: true,
      credential: { id: response.id, publicKey: fromB64(k.public_key as string), counter: Number(k.counter), transports: (k.transports ?? undefined) as never },
    });
  } catch { return false; }
  if (!v.verified) return false;
  (await cookies()).delete(CHALLENGE_COOKIE);
  await coreClient().from("passkey").update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq("id", k.id);
  return markDone(user);
}

/** This session has passed its second step: the database row and the signed cookie. */
export async function markDone(user: { id: string; sessionId: string }, method = "passkey"): Promise<boolean> {
  const { data, error } = await coreClient().rpc("second_step_mark", { p_session: user.sessionId, p_user: user.id, p_method: method });
  if (error || !data) return false;
  await setCookie(SECOND_STEP_COOKIE, await makeProof(user.sessionId), 30 * 86400);
  return true;
}

// ---------------------------------------------------------------- "Sign in with fingerprint" (usernameless)
// The credential is discoverable (residentKey "required" at registration), so the browser offers the person's own
// credentials without being told who they are. The challenge (purpose "signin", no user) rides in the signed cookie.

export async function signInOptions() {
  const w = await where();
  if (!w) throw new Error("Fingerprint sign-in works on the CampusTwin website only.");
  const options = await generateAuthenticationOptions({ rpID: w.rpID, userVerification: "required" });
  await keepChallenge(options.challenge);
  await setCookie(CHALLENGE_COOKIE, await sealValue({ c: options.challenge, p: "signin" }), 300);
  return options;
}

/** Checks a usernameless assertion against core.passkey; returns whose credential it is. Creates no session. */
export async function verifySignIn(response: AuthenticationResponseJSON): Promise<{ ok: true; userId: string } | { ok: false; why: "unknown" | "bad" }> {
  const w = await where();
  const ch = await openValue<{ c: string; p: string }>((await cookies()).get(CHALLENGE_COOKIE)?.value);
  if (!w || !ch || ch.p !== "signin") return { ok: false, why: "bad" };
  if (!(await consumeChallenge(ch.c))) return { ok: false, why: "bad" };
  const { data: k } = await coreClient().from("passkey").select("id, user_id, public_key, counter, transports").eq("credential_id", response.id).maybeSingle();
  if (!k) return { ok: false, why: "unknown" };
  // the credential's user handle is the person's id (set at registration): when the device gives one it must match
  const handle = response.response.userHandle;
  if (handle && Buffer.from(handle, "base64url").toString("utf8") !== (k.user_id as string)) return { ok: false, why: "bad" };
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.c, expectedOrigin: w.origin, expectedRPID: w.rpID, requireUserVerification: true,
      credential: { id: response.id, publicKey: fromB64(k.public_key as string), counter: Number(k.counter), transports: (k.transports ?? undefined) as never },
    });
  } catch { return { ok: false, why: "bad" }; }
  if (!v.verified) return { ok: false, why: "bad" };
  (await cookies()).delete(CHALLENGE_COOKIE);
  await coreClient().from("passkey").update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq("id", k.id);
  return { ok: true, userId: k.user_id as string };
}
