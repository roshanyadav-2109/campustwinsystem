"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { serviceClient, GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import { adminAuth } from "@/lib/auth/service";
import { isPending } from "@/lib/auth/gate";
import { ORG_COOKIE } from "@/lib/context";
import { friendly } from "@/lib/format";
import { ORG_KINDS } from "@/lib/roles";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { passwordProblem } from "@/lib/auth/password";
import type { ActionResult } from "@/components/action-form";
import { humanCheck } from "@/lib/turnstile";

// Self sign-up. Someone not signed in gives their email and organisation details; we remember them for 30 minutes,
// then send the person to Google or Microsoft. The organisation is created only after the provider has confirmed the
// email (see /signup/finish), so a typed email proves nothing by itself. Someone already signed in creates it at once.
// Nothing is seeded: the organisation starts empty; the owner sets up campuses and departments on first visit.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function check(f: FormData): { name: string; kind: string } | string {
  const name = str(f, "name");
  const kind = str(f, "kind");
  if (name.length < 2 || name.length > 120) return "Enter your organisation's name.";
  if (!ORG_KINDS.some(([k]) => k === kind)) return "Choose the type of organisation.";
  return { name, kind };
}

export async function startSignup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const v = check(f);
  if (typeof v === "string") return { error: v };
  const email = str(f, "email").toLowerCase();
  if (!EMAIL.test(email) || email.length > 200) return { error: "Enter your work email." };
  const notHuman = await humanCheck(f);
  if (notHuman) return { error: notHuman };
  const method = str(f, "method");

  if (method === "password") return signupWithPassword(f, email, v);
  if (method !== "google" && method !== "microsoft") return { error: "Choose how you want to sign in." };
  if (method === "google" && !GOOGLE_ON()) return { error: "Sign-up with Google is not open on this site yet." };
  if (method === "microsoft" && !MICROSOFT_ON()) return { error: "Sign-up with Microsoft is not open on this site yet." };

  // review 1, H3: throttled per address and per email before anything is stored
  const ip = await clientIp();
  if ((await lockedFor("signup:" + ip)) > 0 || (await lockedFor("signup-email:" + email)) > 0) return { error: "Too many sign-ups from here. Please try again later." };
  await failed("signup:" + ip, 5);
  await failed("signup-email:" + email, 3);
  const { error } = await serviceClient("plc").rpc("signup_begin", { p_email: email, p_name: v.name, p_kind: v.kind });
  if (error) return { error: friendly(error.message) };
  // The login the provider sign-in will land on (no password; the provider proves the email). The shared Google / Microsoft
  // sign-in does not create logins, so it is made here, marked, and removed within the hour if nobody signs in (plc.signup_cleanup).
  const made = await adminAuth().createUser({ email, email_confirm: true, user_metadata: { full_name: email.split("@")[0] }, app_metadata: { plc_signup_start: true } });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not start your sign-up. Please try again." };
  return { go: `/auth/${method}/start?next=${encodeURIComponent("/signup/finish")}` };
}

// Email and password. We do not send mail, so the email is not confirmed by us; a second step (authenticator app) is
// required before anything opens. An email that already has a login is refused (sign in instead).
async function signupWithPassword(f: FormData, email: string, v: { name: string; kind: string }): Promise<ActionResult> {
  const pw = String(f.get("password") ?? "");
  const problem = passwordProblem(pw, email);
  if (problem) return { error: problem };
  if (pw !== String(f.get("again") ?? "")) return { error: "The two passwords are not the same." };
  if (/@(hr|fin|desk|alum|plc)-demo\.example\.test$/i.test(email)) return { error: "Enter your work email." };
  const ip = await clientIp();
  if ((await lockedFor("signup:" + ip)) > 0) return { error: "Too many sign-ups from here. Please try again later." };
  await failed("signup:" + ip, 5);

  const svc = serviceClient("plc");
  const { data: existing } = await svc.rpc("user_id_for_email", { p_email: email });
  if (existing) return { error: "This email already has a login or is on someone's records. Sign in with Google or Microsoft instead." };
  const made = await adminAuth().createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: email.split("@")[0] }, app_metadata: { pw_signup: true, pw_set: true } });
  if (made.error || !made.data.user) return { error: "Could not create your login. Please try again." };

  const { data: org, error } = await svc.rpc("signup_organisation", { p_name: v.name, p_kind: v.kind, p_owner_email: email });
  if (error || !org) {
    await adminAuth().deleteUser(made.data.user.id);
    return { error: friendly(error?.message) };
  }
  const db = await createClient();
  const { error: inErr } = await db.auth.signInWithPassword({ email, password: pw });
  (await cookies()).set(ORG_COOKIE, org as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  // the second step comes first; set-up follows
  return { go: inErr ? "/login" : "/setup-2step?next=/home" };
}

// Already signed in with Google, Microsoft or a password: make the organisation straight away.
export async function createWhenSignedIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const v = check(f);
  if (typeof v === "string") return { error: v };
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined)?.toLowerCase();
  if (!claims?.claims?.sub || !email) return { error: "Please sign in first." };
  if (await isPending(claims.claims as never)) return { error: "Finish the second step of sign-in first." };

  const { data, error } = await serviceClient("plc").rpc("signup_organisation", { p_name: v.name, p_kind: v.kind, p_owner_email: email });
  if (error || !data) return { error: friendly(error?.message) };
  (await cookies()).set(ORG_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}
