"use server";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { rememberInstitution } from "@/lib/org";
import { demoRole, demoSlugFor } from "@/lib/demo";
import type { ActionResult } from "@/components/action-form";

// Sign in as one of the demo logins without typing a password. The password is a deployment secret (DEMO_PASSWORD) and
// never reaches the browser; the browser sends only the role key. Only a kv.demo login whose record is at the demo
// institution is used, and only then is it marked as a demo login (app_metadata.demo, which skips the second step).
export async function demoSignIn(_: ActionResult, form: FormData): Promise<ActionResult> {
  const password = process.env.DEMO_PASSWORD;
  const role = demoRole(String(form.get("role") ?? ""));
  if (!password || !role || !role.email.endsWith("kv.demo")) return { error: "The demo is not available here." };
  const slug = demoSlugFor(role);
  const admin = serviceClient();
  const [{ data: schoolOf }, { data: site }] = await Promise.all([
    admin.rpc("demo_login_school" as never, { p_email: role.email } as never),
    admin.from("school").select("id").eq("slug", slug).maybeSingle(),
  ]);
  const siteId = Number((site as { id?: number } | null)?.id ?? 0);
  if (!siteId || Number(schoolOf ?? 0) !== siteId) return { error: "The demo is not available right now. Please try again later." };
  const db = await createClient();
  const { data, error } = await db.auth.signInWithPassword({ email: role.email, password });
  if (error || !data.user) return { error: "The demo could not sign you in. Please try again later." };
  if ((data.user.app_metadata as { demo?: boolean } | undefined)?.demo !== true) {
    // mark it, then take a fresh token that carries the mark
    const { error: markErr } = await serviceClient("core").auth.admin.updateUserById(data.user.id, { app_metadata: { demo: true } });
    if (markErr) { await db.auth.signOut(); return { error: "The demo could not sign you in. Please try again later." }; }
    await db.auth.refreshSession();
  }
  await rememberInstitution(slug);
  return { go: "/home" };
}
