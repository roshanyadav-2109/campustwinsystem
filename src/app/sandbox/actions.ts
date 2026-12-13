"use server";
// One-click demo sign-in, DEMO environment only (src/lib/sandbox.ts says why it cannot work on live). No password, no email,
// no second step: the service key makes a one-time sign-in token for the login and it is exchanged here at once for a session
// (a token session, not a password one, so the second step is not owed; src/lib/auth/two-step.ts).
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthClient } from "@/lib/supabase/server";
import { sandboxReady, demoLogins } from "@/lib/sandbox";
import { resolveLogin } from "@/lib/auth/resolve-login";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const SUFFIX = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";
const LABEL = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type DemoResult = { go: string } | { error: string };

/** Signs in as `email` (one of the listed logins, or any login of the demo database) and says where to go. */
export async function demoSignIn(emailIn: string, hostIn: string, pathIn: string): Promise<DemoResult> {
  if (!(await sandboxReady())) return { error: "Demo sign-in works only in the demo environment." };
  const email = String(emailIn ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return { error: "Enter a login's email." };
  const host = LABEL.test(String(hostIn ?? "")) ? String(hostIn) : null;
  const path = typeof pathIn === "string" && pathIn.startsWith("/") && !pathIn.startsWith("//") ? pathIn.slice(0, 300) : "/dashboard";

  const admin = createAdminClient();
  // Someone only just added (a new institution's main admin at go-live, a new teacher or student) has no login yet: on live
  // their first Google sign-in makes it from the institution's records. Do the same here, so a typed email works as it would.
  try {
    const resolved = await resolveLogin(admin, email, LABEL.test(String(hostIn ?? "")) ? String(hostIn) : null);
    if (resolved) await admin.rpc("release_login_email" as never, { p_email: email, p_keep: resolved.userId } as never);
  } catch { /* the listed demo logins already exist; a failure here only means the usual lookup below decides */ }
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) return { error: "There is no login with that email in the demo." };
  const auth = await createAuthClient();
  await auth.auth.signOut({ scope: "local" }).catch(() => undefined);
  const { error: vErr } = await auth.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (vErr) return { error: "Sign-in did not go through. Try again." };

  // The listed button says where it lands; a typed email lands on the institution's portal (or the console for our team).
  let where = host;
  if (!where) {
    const known = (await demoLogins()).find((l) => l.email.toLowerCase() === email && l.email);
    where = known?.host ?? null;
  }
  if (!where) {
    const { data: p } = await admin.from("profile").select("school_id").eq("id", data.user.id).maybeSingle();
    const sid = (p as { school_id?: number } | null)?.school_id;
    const { data: s } = sid ? await admin.from("school").select("slug").eq("id", sid).maybeSingle() : { data: null };
    where = (s as { slug?: string } | null)?.slug ?? "console";
  }
  return { go: `https://${where}${SUFFIX}.${BASE}${host ? path : where === "console" ? "/console" : "/dashboard"}` };
}
