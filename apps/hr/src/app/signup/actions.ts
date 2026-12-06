"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { serviceClient, GOOGLE_ON } from "@/lib/service";
import { ORG_COOKIE } from "@/lib/context";
import { friendly } from "@/lib/format";
import { STATES, ORG_KINDS } from "@/lib/states";
import { requireStrong } from "@/lib/strong";
import { clientIp, lockedFor, failed } from "@/lib/auth-gate";
import { passwordProblem } from "@/lib/password";
import type { ActionResult } from "@/components/action-form";
import { humanCheck } from "@/lib/turnstile";

// Self sign-up. Someone not signed in gives their email and organisation details;
// we remember them for 30 minutes, then send the person to Google. The
// organisation is created only after Google has confirmed the email (see
// /signup/finish), so a typed email proves nothing by itself.
// Someone already signed in skips Google and creates the organisation at once.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function check(f: FormData): { name: string; kind: string; state: string } | string {
  const name = str(f, "name");
  const kind = str(f, "kind");
  const state = str(f, "state");
  if (name.length < 2 || name.length > 120) return "Enter your organisation's name.";
  if (!ORG_KINDS.some(([k]) => k === kind)) return "Choose the type of organisation.";
  if (!(STATES as readonly string[]).includes(state)) return "Choose your state.";
  return { name, kind, state };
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
  if (method === "microsoft" && process.env.HR_MICROSOFT_SIGNIN !== "1") return { error: "Sign-up with Microsoft is not open on this site yet." };

  const core = serviceClient("core");
  const { error } = await core.rpc("signup_begin", { p_email: email, p_name: v.name, p_kind: v.kind, p_state: v.state });
  if (error) return { error: friendly(error.message) };
  // the login the provider sign-in will land on (no password; Google or Microsoft proves the email)
  const made = await core.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: email.split("@")[0] } });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not start your sign-up. Please try again." };
  return { go: `/auth/${method}/start?next=${encodeURIComponent("/signup/finish")}` };
}

// Email and password. We cannot send mail, so the email is not confirmed by us: the owner proves it later by signing
// in with Google or Microsoft if they want, and a second step (authenticator app) is required before
// anything opens. An email that already has a login is refused (sign in instead); nobody's existing login is touched.
async function signupWithPassword(f: FormData, email: string, v: { name: string; kind: string; state: string }): Promise<ActionResult> {
  const pw = String(f.get("password") ?? "");
  const problem = passwordProblem(pw, email);
  if (problem) return { error: problem };
  if (pw !== String(f.get("again") ?? "")) return { error: "The two passwords are not the same." };
  if (/@hr-demo\.example\.test$/i.test(email)) return { error: "Enter your work email." };
  const ip = await clientIp();
  // five sign-ups from one address lock it for 15 minutes, doubling each time
  if ((await lockedFor("signup:" + ip)) > 0) return { error: "Too many sign-ups from here. Please try again later." };
  await failed("signup:" + ip, 5);

  const core = serviceClient("core");
  const { data: existing } = await serviceClient("hr").rpc("user_id_for_email" as never, { p_email: email } as never);
  if (existing) return { error: "This email already has a login or is on someone's records. Sign in with Google or Microsoft instead." };
  const made = await core.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: email.split("@")[0] }, app_metadata: { pw_signup: true, pw_set: true } });
  if (made.error || !made.data.user) return { error: "Could not create your login. Please try again." };

  const { data: org, error } = await core.rpc("signup_organisation", { p_name: v.name, p_kind: v.kind, p_state: v.state, p_owner_email: email });
  if (error || !org) {
    await core.auth.admin.deleteUser(made.data.user.id);
    return { error: friendly(error?.message) };
  }
  const db = await createClient();
  const { error: inErr } = await db.auth.signInWithPassword({ email, password: pw });
  (await cookies()).set(ORG_COOKIE, org as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  // the second step comes first; /setup follows
  return { go: inErr ? "/login" : "/verify-2step?next=/setup" };
}

// Already signed in with Google (or a password): make the organisation straight away.
export async function createWhenSignedIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const v = check(f);
  if (typeof v === "string") return { error: v };
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined)?.toLowerCase();
  if (!claims?.claims?.sub || !email) return { error: "Please sign in first." };
  await requireStrong(claims.claims);

  const { data, error } = await serviceClient("core").rpc("signup_organisation", { p_name: v.name, p_kind: v.kind, p_state: v.state, p_owner_email: email });
  if (error || !data) return { error: friendly(error?.message) };
  (await cookies()).set(ORG_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/setup" };
}
