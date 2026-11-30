"use server";
import { cookies } from "next/headers";
import { ORG_COOKIE } from "@/lib/context";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { demoEmail } from "@/lib/demo";
import type { ActionResult } from "@/components/action-form";

// Sign in as one of the demo logins without typing a password. The password is a
// deployment secret and never reaches the browser; the browser sends only the role key.
export async function demoSignIn(_: ActionResult, form: FormData): Promise<ActionResult> {
  const password = process.env.HR_DEMO_PASSWORD;
  const email = demoEmail(String(form.get("role") ?? ""));
  if (!password || !email) return { error: "The demo is not available here." };
  // the account must be one of the demo organisation's logins
  const { data: ok } = await serviceClient("hr").rpc("demo_login_ok" as never, { p_email: email } as never);
  if (ok !== true) return { error: "The demo is not available right now. Please try again later." };
  // Demo logins skip the second step. The mark is written here, on the server, and only for a login the database
  // confirmed above; the browser never says who is a demo login.
  const { data: flagged } = await serviceClient("hr").rpc("demo_flag" as never, { p_email: email } as never);
  if (flagged !== true) return { error: "The demo is not available right now. Please try again later." };
  const db = await createClient();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) return { error: "The demo could not sign you in. Please try again later." };
  // remember the demo organisation, so the first page never has to guess which one to open
  const { data: site } = await serviceClient("hr").from("demo_site" as never).select("org_id").maybeSingle();
  const orgId = (site as { org_id?: string } | null)?.org_id;
  if (orgId) (await cookies()).set(ORG_COOKIE, orgId, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}
