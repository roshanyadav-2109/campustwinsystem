"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { serviceClient, GOOGLE_ON } from "@/lib/service";
import { ORG_COOKIE } from "@/lib/context";
import { friendly } from "@/lib/format";
import { STATES, ORG_KINDS } from "@/lib/states";
import type { ActionResult } from "@/components/action-form";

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
  if (!GOOGLE_ON()) return { error: "Sign-up is not open on this site yet." };

  const core = serviceClient("core");
  const { error } = await core.rpc("signup_begin", { p_email: email, p_name: v.name, p_kind: v.kind, p_state: v.state });
  if (error) return { error: friendly(error.message) };
  // the login the Google sign-in will land on (no password; Google proves the email)
  const made = await core.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: email.split("@")[0] } });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not start your sign-up. Please try again." };
  return { go: `/auth/google/start?next=${encodeURIComponent("/signup/finish")}` };
}

// Already signed in with Google (or a password): make the organisation straight away.
export async function createWhenSignedIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const v = check(f);
  if (typeof v === "string") return { error: v };
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined)?.toLowerCase();
  if (!claims?.claims?.sub || !email) return { error: "Please sign in first." };

  const { data, error } = await serviceClient("core").rpc("signup_organisation", { p_name: v.name, p_kind: v.kind, p_state: v.state, p_owner_email: email });
  if (error || !data) return { error: friendly(error?.message) };
  (await cookies()).set(ORG_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/setup" };
}
