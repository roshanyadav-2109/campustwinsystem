"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";
import { ORG_COOKIE } from "@/lib/context";
import { claimGate, prepareLogin, passwordToken, heldClaim as held, holdClaim as hold, CLAIM_COOKIE } from "@/lib/gate";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import type { ActionResult } from "@/components/action-form";

// A student claims their placement record. Before sign-in: email + roll number + the code the placement office gave them
// (checked, not used up; throttled per address and per email). Then they sign in (Google / Microsoft, or a password they set
// once with a one-time link), and after sign-in the record is linked by package B's plc.claim_my_record (which checks the
// same three things again against the signed-in, proven login and uses the code up).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const NO = "Those details do not match a record that can be claimed. Check them, or ask your placement office for a new code.";


export async function claimStart(_: ActionResult, f: FormData): Promise<ActionResult> {
  const email = str(f, "email").toLowerCase(), roll = str(f, "roll"), code = str(f, "code").toUpperCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return { error: "Enter the email your institution has on record for you." };
  if (!roll || roll.length > 40 || !/^[A-Z0-9]{6,12}$/.test(code)) return { error: "Enter your roll number and the code from your placement office." };
  const keys = [`plcclaimip:${await clientIp()}`, `plcclaim:${email}`];
  for (const k of keys) if ((await lockedFor(k)) > 0) return { error: "Too many tries. Please wait a while and try again." };
  const g = await claimGate(email, roll, code);
  if (!g.ok) { await failed(keys[0], 10); await failed(keys[1], 5); return { error: NO }; }
  if (!(await prepareLogin(g))) return { error: "Something went wrong. Please try again." };
  await hold({ email, roll, code });
  return { go: "/claim?step=sign-in" };
}

// "Continue with Google / Microsoft": the provider proves the email; it brings the student back here to finish.
export async function claimProvider(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await held();
  if (!h) return { error: "Start again: your details were kept for 30 minutes only.", go: "/claim" };
  const method = str(f, "method");
  if ((method === "google" && !GOOGLE_ON()) || (method === "microsoft" && !MICROSOFT_ON()) || !["google", "microsoft"].includes(method)) return { error: "That sign-in is not available here." };
  const g = await claimGate(h.email, h.roll, h.code);
  if (!g.ok || !(await prepareLogin(g))) return { error: NO };
  return { go: `/auth/${method}/start?next=${encodeURIComponent("/claim")}` };
}

// No Google or Microsoft account: a one-time link to set a password on the login the gate made (then a second step).
export async function claimPassword(_: ActionResult, _f: FormData): Promise<ActionResult> {
  const h = await held();
  if (!h) return { error: "Start again: your details were kept for 30 minutes only.", go: "/claim" };
  const g = await claimGate(h.email, h.roll, h.code);
  if (!g.ok) return { error: NO };
  const token = await passwordToken(g, () => claimGate(h.email, h.roll, h.code), "claim");
  if (!token) return { error: "A password cannot be set up for this email here (it already has a login, or it is used elsewhere). Sign in with Google or Microsoft using this email, or with your existing password, then come back to this page." };
  return { go: `/set-password/${token}` };
}

// Signed in: link the record (package B decides).
export async function claimFinish(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await createClient();
  const { data: c } = await db.auth.getClaims();
  if (!c?.claims?.sub) return { error: "Sign in first.", go: "/login?next=/claim" };
  if (await isPending(c.claims as never)) return { go: "/verify-2step?next=/claim" };
  const h = await held();
  const roll = str(f, "roll") || h?.roll || "", code = (str(f, "code") || h?.code || "").toUpperCase();
  if (!roll || !code) return { error: "Enter your roll number and the code from your placement office." };
  const { data, error } = await loose(db).rpc("claim_my_record", { p_roll: roll, p_code: code });
  if (error) return { error: error.message.startsWith("Too many") ? error.message : "That could not be done. Please try again." };
  const r = (data ?? {}) as { ok?: boolean; unproven?: boolean; org_id?: string };
  if (r.unproven) return { error: "This login has not proven its email. Sign out, then sign in with Google or Microsoft using your record's email." };
  if (!r.ok || !r.org_id) return { error: `${NO} You are signed in as ${String(c.claims.email ?? "")}: the record's email must be this login's email.` };
  const jar = await cookies();
  jar.delete(CLAIM_COOKIE);
  jar.set(ORG_COOKIE, r.org_id, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}
