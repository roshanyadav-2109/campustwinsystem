"use server";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase";
import { adminAuth, coreService } from "@/lib/auth/service";
import { isPending, safeNext, type Claims } from "@/lib/auth/gate";
import { passwordProblem } from "@/lib/auth/password";

// Every step of password sign-in and the second step. Each action works out who is signed in itself (never from
// what the browser sends), counts wrong tries in core.auth_throttle, and returns plain data (no redirects).
export type Result = { error?: string; go?: string; codes?: string[]; options?: unknown; factorId?: string; qr?: string; secret?: string };
const err = (error: string): Result => ({ error });
type Who = NonNullable<Awaited<ReturnType<typeof me>>>;
type Rpc = { schema: (s: string) => { rpc: (f: string, a?: object) => Promise<{ data: unknown; error: { message: string } | null }> } };

async function ip(): Promise<string> {
  const h = await headers();
  return (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
}
async function lockedFor(key: string): Promise<number> {
  const { data } = await coreService().rpc("auth_throttle_check", { p_key: key });
  return typeof data === "number" ? data : 0;
}
const tooMany = (s: number) => err(`Too many tries. Try again in ${s >= 120 ? Math.ceil(s / 60) + " minutes" : s + " seconds"}.`);
async function fail(key: string, free = 5) { await coreService().rpc("auth_throttle_fail", { p_key: key, p_free: free }); }
async function clear(key: string) { await coreService().rpc("auth_throttle_clear", { p_key: key }); }

async function me() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const claims = data?.claims as (Claims & { sub?: string; email?: string }) | undefined;
  if (!claims?.sub) return null;
  return { db, claims, userId: claims.sub, email: claims.email ?? null };
}
async function methods(userId: string) {
  const { data } = await coreService().rpc("second_step_methods", { p_user: userId });
  const m = (data ?? {}) as { totp?: number; codes?: number };
  return { totp: Number(m.totp ?? 0), codes: Number(m.codes ?? 0) };
}
// Adding a second step is allowed when nothing is set up yet, or once this session has passed one.
async function mayEnrol(w: Who) {
  const m = await methods(w.userId);
  const pending = await isPending(w.claims);
  return { m, ok: !pending || m.totp === 0 };
}
// Backup codes are issued with the first second step (the database needs a session that passed one).
async function issueCodes(w: Who, m: { codes: number }): Promise<string[]> {
  if (m.codes > 0) return [];
  const { data, error } = await (w.db as unknown as Rpc).schema("public").rpc("mfa_backup_issue");
  return error || !Array.isArray(data) ? [] : (data as string[]);
}

// ---------------------------------------------------------------- password sign-in
export async function signInPassword(_: Result | null, form: FormData): Promise<Result> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? ""));
  if (!email || !password || email.length > 200 || password.length > 200) return err("Enter your email and password.");
  const keys = [`pw:${email}`, `pwip:${await ip()}`];
  for (const k of keys) { const s = await lockedFor(k); if (s > 0) return tooMany(s); }
  const db = await createClient();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    await fail(keys[0]);
    await fail(keys[1], 30);
    return err("That email and password do not match an account.");
  }
  await clear(keys[0]);
  return { go: `/verify-2step?next=${encodeURIComponent(next)}` };
}

// ---------------------------------------------------------------- authenticator app
export async function totpEnrolStart(): Promise<Result> {
  const w = await me(); if (!w) return err("Sign in again.");
  if (!(await mayEnrol(w)).ok) return err("Use one of your existing second steps first.");
  const { data: u } = await w.db.auth.getUser();
  for (const f of u.user?.factors ?? []) if (f.factor_type === "totp" && f.status !== "verified") await w.db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await w.db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity", friendlyName: "Authenticator " + Date.now().toString(36) });
  if (error || !data) return err("Could not start the authenticator set-up. Try again.");
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function totpEnrolVerify(factorId: string, code: string): Promise<Result> {
  const w = await me(); if (!w) return err("Sign in again.");
  const { m, ok } = await mayEnrol(w); if (!ok) return err("Use one of your existing second steps first.");
  const key = `totp:${w.userId}`;
  const s = await lockedFor(key); if (s > 0) return tooMany(s);
  if (!/^\d{6}$/.test(code.trim())) return err("Enter the 6 digits from the app.");
  const { error } = await w.db.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
  if (error) { await fail(key); return err("That code did not work. Check the app and try again."); }
  await clear(key);
  return { codes: await issueCodes(w, m) };
}

export async function totpVerify(code: string, next: string): Promise<Result> {
  const w = await me(); if (!w) return err("Sign in again.");
  const key = `totp:${w.userId}`;
  const s = await lockedFor(key); if (s > 0) return tooMany(s);
  if (!/^\d{6}$/.test(code.trim())) return err("Enter the 6 digits from the app.");
  const { data: f } = await w.db.auth.mfa.listFactors();
  const factor = f?.totp?.[0];
  if (!factor) return err("No authenticator app is set up for this login.");
  const { error } = await w.db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
  if (error) { await fail(key); return err("That code did not work. Check the app and try again."); }
  await clear(key);
  return { go: safeNext(next) };
}

// ---------------------------------------------------------------- backup code: lost device
// A good code removes the person's authenticators (core.mfa_reset), so they set up again at once.
export async function backupUse(code: string): Promise<Result> {
  const w = await me(); if (!w) return err("Sign in again.");
  if (code.length > 40) return err("That code did not work.");
  const { data, error } = await (w.db as unknown as Rpc).schema("public").rpc("mfa_backup_use", { p_code: code });
  if (error) return err(error.message.startsWith("Too many") ? error.message : "That code did not work.");
  if (data !== true) return err("That code did not work.");
  return { go: "/setup-2step" };
}

// ---------------------------------------------------------------- the "set your password" link an administrator made
export async function setPasswordWithLink(token: string, password: string, again: string): Promise<Result> {
  if (!/^[0-9a-f]{20,80}$/.test(token)) return err("This link is not valid.");
  const svc = coreService();
  const gone = "This link has already been used or has expired. Ask your administrator for a new one.";
  const { data: who } = await svc.rpc("password_set_peek", { p_token: token });
  if (!who) return err(gone);
  const { data: u } = await adminAuth().getUserById(who as string);
  const problem = passwordProblem(password, u.user?.email);
  if (problem) return err(problem);
  if (password !== again) return err("The two passwords are not the same.");
  const { data: used } = await svc.rpc("password_set_use", { p_token: token });
  if (!used || used !== who) return err(gone);
  const { error } = await adminAuth().updateUserById(used as string, { password, email_confirm: true });
  if (error) {
    await adminAuth().updateUserById(used as string, { app_metadata: { pw_set: null } }); // so the administrator can make a new link
    return err("The password could not be saved. Ask your administrator for a new link.");
  }
  return { go: "/login?set=1" };
}
