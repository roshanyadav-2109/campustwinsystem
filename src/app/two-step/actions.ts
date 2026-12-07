"use server";
import { headers } from "next/headers";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { createAuthClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";
import { logSignInAttempt } from "@/lib/access-log";
import { clearTries, failedTry, lockedFor, waitText } from "@/lib/auth/core-client";
import { authenticationOptions, clearProof, markDone, methodsOf, registrationOptions, verifyAuthentication, verifyRegistration } from "@/lib/auth/passkey";
import { currentPerson, secondStepPage, usableMethods, type Person } from "@/lib/auth/second-step";
import { OFFICE_LOGIN_TEXT } from "@/lib/auth/fingerprint-scope";

// Everything the password sign-in, /setup-2step and /verify-2step screens do. Each action finds the person from the
// signed session itself (never from what the browser says) and checks where they stand.

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const NO = "Sign in again to continue.";

const logOk = async (p: Person, how: string) => logSignInAttempt({ headers: await headers() }, { ok: true, email: p.email, userId: p.id, provider: "password", reason: how });

// ---------------------------------------------------------------- email + password
export async function passwordSignIn(emailIn: string, password: string, next?: string | null): Promise<{ ok: true; to: string } | Fail> {
  const email = String(emailIn ?? "").trim().toLowerCase().slice(0, 200);
  if (!email || !password || password.length > 200) return fail("Enter your email and password.");
  const key = `pw:${email}`;
  const wait = await lockedFor(key);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  const supabase = await createAuthClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const w = await failedTry(key);
    await logSignInAttempt({ headers: await headers() }, { ok: false, email, provider: "password", reason: "password_wrong" });
    return fail(w > 0 ? `Too many tries. Try again in ${waitText(w)}.` : "That email and password don't match.");
  }
  await clearTries(key);
  const p = await currentPerson();
  if (!p) return fail("Sign-in didn't go through. Try again.");
  const to = safeNext(next);
  if (p.done) { await logOk(p, "password"); return { ok: true, to }; }
  return { ok: true, to: `${await secondStepPage(p.id)}?next=${encodeURIComponent(to)}` };
}

// A person may add a second step when they have none yet, or when they have already passed one.
async function enrolling(): Promise<Person | null> {
  const p = await currentPerson();
  if (!p || !p.password) return null;
  if (p.done) return p;
  const m = await usableMethods(p.id);
  return m.totp + m.passkeys === 0 ? p : null;
}
// First second step ever: show the backup codes once.
async function firstCodes(p: Person): Promise<string[] | null> {
  const m = await methodsOf(p.id);
  if (m.codes > 0) return null;
  const supabase = await createAuthClient();
  const { data, error } = await supabase.rpc("mfa_backup_issue" as never);
  return error ? null : ((data ?? []) as unknown as string[]);
}

// ---------------------------------------------------------------- passkey
export async function passkeyRegisterOptions() {
  const p = await enrolling();
  if (!p) return fail(NO);
  if (!(await usableMethods(p.id)).fingerprint) return fail(OFFICE_LOGIN_TEXT);
  try { return { ok: true as const, options: await registrationOptions({ id: p.id, email: p.email }) }; }
  catch (e) { return fail(e instanceof Error ? e.message : "Fingerprint isn't available here."); }
}
export async function passkeyRegisterVerify(response: RegistrationResponseJSON, name: string): Promise<{ ok: true; codes: string[] | null } | Fail> {
  const p = await enrolling();
  if (!p) return fail(NO);
  if (!(await usableMethods(p.id)).fingerprint) return fail(OFFICE_LOGIN_TEXT);
  if (!(await verifyRegistration(p, response, name))) return fail("The fingerprint couldn't be saved. Try again.");
  if (!(await markDone(p))) return fail("Sign in again to continue.");
  await logOk(p, "fingerprint_set_up");
  return { ok: true, codes: await firstCodes(p) };
}
export async function passkeyAuthOptions() {
  const p = await currentPerson();
  if (!p?.password) return fail(NO);
  if (!(await usableMethods(p.id)).fingerprint) return fail(OFFICE_LOGIN_TEXT);
  const wait = await lockedFor(`pk:${p.id}`);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  try {
    const options = await authenticationOptions({ id: p.id });
    return options ? { ok: true as const, options } : fail("No fingerprint is set up for this account.");
  } catch (e) { return fail(e instanceof Error ? e.message : "Fingerprint isn't available here."); }
}
export async function passkeyAuthVerify(response: AuthenticationResponseJSON): Promise<{ ok: true } | Fail> {
  const p = await currentPerson();
  if (!p?.password) return fail(NO);
  if (!(await usableMethods(p.id)).fingerprint) return fail(OFFICE_LOGIN_TEXT);
  const wait = await lockedFor(`pk:${p.id}`);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  if (!(await verifyAuthentication(p, response))) {
    await failedTry(`pk:${p.id}`);
    return fail("That fingerprint didn't work. Try again, or use another way.");
  }
  await clearTries(`pk:${p.id}`);
  await logOk(p, "fingerprint");
  return { ok: true };
}

// ---------------------------------------------------------------- authenticator app
export async function totpEnrol() {
  const p = await enrolling();
  if (!p) return fail(NO);
  const supabase = await createAuthClient();
  // an earlier, unfinished try is dropped first
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "CampusTwin", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}` });
  if (error || !data) return fail("The authenticator couldn't be set up. Try again.");
  return { ok: true as const, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}
export async function totpEnrolVerify(factorId: string, code: string): Promise<{ ok: true; codes: string[] | null } | Fail> {
  const p = await enrolling();
  if (!p) return fail(NO);
  const wait = await lockedFor(`totp:${p.id}`);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  const supabase = await createAuthClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\s/g, "") });
  if (error) { await failedTry(`totp:${p.id}`); return fail("That code isn't right. Check the app and try again."); }
  await clearTries(`totp:${p.id}`);
  await logOk(p, "authenticator_set_up");
  return { ok: true, codes: await firstCodes(p) };
}
export async function totpVerify(code: string): Promise<{ ok: true } | Fail> {
  const p = await currentPerson();
  if (!p?.password) return fail(NO);
  const wait = await lockedFor(`totp:${p.id}`);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  const supabase = await createAuthClient();
  const { data: list } = await supabase.auth.mfa.listFactors();
  const factor = list?.totp?.find((f) => f.status === "verified");
  if (!factor) return fail("No authenticator is set up for this account.");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: String(code).replace(/\s/g, "") });
  if (error) {
    const w = await failedTry(`totp:${p.id}`);
    return fail(w > 0 ? `Too many tries. Try again in ${waitText(w)}.` : "That code isn't right. Check the app and try again.");
  }
  await clearTries(`totp:${p.id}`);
  await logOk(p, "authenticator");
  return { ok: true };
}

// ---------------------------------------------------------------- backup codes
/** Lost the device: a backup code removes the second steps (and every other session); the person sets up again. */
export async function redeemBackupCode(code: string): Promise<{ ok: true; to: string } | Fail> {
  const p = await currentPerson();
  if (!p?.password) return fail(NO);
  const supabase = await createAuthClient();
  const { data, error } = await supabase.rpc("mfa_backup_use" as never, { p_code: String(code ?? "") } as never);
  if (error) return fail(/Too many/.test(error.message) ? "Too many tries. Try again later." : "That code didn't work.");
  if (!data) return fail("That code didn't work.");
  await clearProof();
  await logSignInAttempt({ headers: await headers() }, { ok: true, email: p.email, userId: p.id, provider: "password", reason: "backup_code_used" });
  return { ok: true, to: "/setup-2step" };
}
/** Ten new codes (the old ones stop working). Only after the second step is passed. */
export async function newBackupCodes(): Promise<{ ok: true; codes: string[] } | Fail> {
  const p = await currentPerson();
  if (!p?.password || !p.done) return fail(NO);
  const supabase = await createAuthClient();
  const { data, error } = await supabase.rpc("mfa_backup_issue" as never);
  return error ? fail("The codes couldn't be made. Try again.") : { ok: true, codes: (data ?? []) as unknown as string[] };
}
