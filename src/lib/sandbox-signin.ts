import "server-only";
// The DEMO environment's sign-in without a password (src/lib/sandbox.ts says why it cannot work on live): the one-click
// buttons on /sandbox and the investor demo's switcher (/demo-switch, https://demo.campustwin.org) both come here.
// The service key makes a one-time sign-in token for the login and it is exchanged at once for a session in this browser
// (a token session, not a password one, so no second step is owed; src/lib/auth/two-step.ts). The browser is then registered
// as a named device of that login ("Demo browser"), so no product stops to ask for a device name.
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthClient } from "@/lib/supabase/server";
import { sandboxReady } from "@/lib/sandbox";
import { resolveLogin } from "@/lib/auth/resolve-login";
import { decodeClaims } from "@/lib/auth/two-step";
import { coreClient } from "@/lib/auth/core-client";
import { markDeviceOk, registerDevice } from "@/lib/auth/device";

export const DEMO_DEVICE_NAME = "Demo browser";

/** Signs this browser in as `email` (demo only). Returns the login's id, or an error to show. */
export async function sandboxSignIn(emailIn: string, hostSlug: string | null): Promise<{ userId: string } | { error: string }> {
  if (!(await sandboxReady())) return { error: "Demo sign-in works only in the demo environment." };
  const email = String(emailIn ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return { error: "Enter a login's email." };
  const admin = createAdminClient();
  // Someone only just added (a new institution's main admin at go-live, a new teacher or student) has no login yet: on live
  // their first Google sign-in makes it from the institution's records. Do the same here, so a typed email works as it would.
  try {
    const resolved = await resolveLogin(admin, email, hostSlug);
    if (resolved) await admin.rpc("release_login_email" as never, { p_email: email, p_keep: resolved.userId } as never);
  } catch { /* the listed demo logins already exist; a failure here only means the usual lookup below decides */ }
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) return { error: "There is no login with that email in the demo." };
  const auth = await createAuthClient();
  await auth.auth.signOut({ scope: "local" }).catch(() => undefined);
  const { data: v, error: vErr } = await auth.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (vErr || !v.session) return { error: "Couldn't sign you in. Please try again." };

  // the named device: registered and named now, so neither CampusTwin nor the other products ask for a name
  const sessionId = String(decodeClaims(v.session.access_token)?.session_id ?? "");
  if (sessionId) {
    try {
      const reg = await registerDevice(data.user.id, sessionId);
      if (reg && !reg.name) await coreClient().rpc("device_rename", { p_user: data.user.id, p_device: reg.deviceId, p_name: DEMO_DEVICE_NAME });
      await markDeviceOk(sessionId);
    } catch { /* never block the demo over this: the product then asks for the name itself */ }
  }
  return { userId: data.user.id };
}
