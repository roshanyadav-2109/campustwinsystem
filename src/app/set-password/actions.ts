"use server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { coreClient } from "@/lib/auth/core-client";
import { passwordProblem } from "@/lib/auth/two-step";

// A new person chooses their password with the one-time link their institution gave them. The link works once, for
// 24 hours, and only while the person has no password. Their second step is set up at the first sign-in.
export async function setPasswordWithLink(token: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f]{48}$/.test(String(token))) return { ok: false, error: "This link doesn't work. Ask for a new one." };
  const core = coreClient();
  const { data: peek } = await core.rpc("password_set_peek", { p_token: token });
  if (!peek) return { ok: false, error: "This link doesn't work. Ask for a new one." };
  const admin = createAdminClient();
  const { data: got } = await admin.auth.admin.getUserById(peek as string);
  const email = got.user?.email ?? "";
  const problem = passwordProblem(String(password ?? ""), email);
  if (problem) return { ok: false, error: problem };
  // the link is used up first, so two tries can never both succeed
  const { data: uid } = await core.rpc("password_set_use", { p_token: token });
  if (!uid) return { ok: false, error: "This link doesn't work. Ask for a new one." };
  const { error } = await admin.auth.admin.updateUserById(uid as string, { password, app_metadata: { pw_set: true } });
  if (error) return { ok: false, error: "The password couldn't be saved. Ask for a new link." };
  const { data: link } = await core.from("password_set_link").select("school_id, created_by").eq("user_id", uid as string).order("id", { ascending: false }).limit(1).maybeSingle();
  const h = await headers();
  if (link?.school_id) {
    await admin.rpc("access_log_security" as never, {
      p_school: link.school_id, p_actor: link.created_by ?? null, p_target: email, p_action: "password set", p_label: "A new person set their password with the link",
      p_ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, p_ua: h.get("user-agent"), p_country: h.get("cf-ipcountry"),
    } as never);
  }
  return { ok: true };
}
