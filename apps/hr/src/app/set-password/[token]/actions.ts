"use server";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { clientIp, lockedFor, failed, waitText } from "@/lib/auth-gate";
import { passwordProblem } from "@/lib/password";
import { peekSetPassword } from "@/lib/set-password";
import type { ActionResult } from "@/components/action-form";

// A new person sets their first password from the one-time link their HR Head made (24 hours, single use).
// This is not a password reset: the database only accepts the link while the login has no password at all.
export async function setFirstPassword(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = String(f.get("token") ?? "");
  const pw = String(f.get("password") ?? "");
  const again = String(f.get("again") ?? "");
  const ip = await clientIp();
  const wait = await lockedFor("setpw:" + ip);
  if (wait > 0) return { error: waitText(wait) };
  await failed("setpw:" + ip, 20);

  const who = await peekSetPassword(token);
  if (!who) return { error: "This link has expired or was already used. Ask your HR Head for a new one." };
  const problem = passwordProblem(pw, who.email);
  if (problem) return { error: problem };
  if (pw !== again) return { error: "The two passwords are not the same." };

  const core = serviceClient("core");
  const { data: uid } = await serviceClient("hr").rpc("setpw_use" as never, { p_token: token } as never);
  if (uid !== who.userId) return { error: "This link has expired or was already used. Ask your HR Head for a new one." };
  const { error } = await core.auth.admin.updateUserById(who.userId, { password: pw, app_metadata: { pw_set: true } });
  if (error) return { error: "The password could not be saved. Ask your HR Head for a new link." };
  await serviceClient("hr").rpc("log_set_password_used" as never, { p_user: who.userId } as never);

  // straight on to the second step
  const db = await createClient();
  const { error: inErr } = await db.auth.signInWithPassword({ email: who.email, password: pw });
  return { go: inErr ? "/login" : "/verify-2step?next=/home" };
}
