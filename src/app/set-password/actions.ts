"use server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { coreClient } from "@/lib/auth/core-client";
import { pinProblem } from "@/lib/auth/pin";

// A person chooses their 6-digit PIN with the one-time link their institution gave them (1062: PINs replace passwords; the
// address stays /set-password so links already handed out keep working). The link works once, for 24 hours; it also resets a
// forgotten PIN. A new browser is still confirmed with Google or Microsoft at the first PIN sign-in there.
export async function setPinWithLink(token: string, pin: string, again: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f]{48}$/.test(String(token))) return { ok: false, error: "This link doesn't work. Ask for a new one." };
  const v = String(pin ?? "").trim();
  if (v !== String(again ?? "").trim()) return { ok: false, error: "The two PINs are not the same." };
  const problem = pinProblem(v);
  if (problem) return { ok: false, error: problem };
  const core = coreClient();
  // the link is used and the PIN set together, so two tries can never both succeed
  const { data: uid, error } = await core.rpc("pin_link_use" as never, { p_token: token, p_pin: v } as never);
  if (error) return { ok: false, error: /6 digits|too easy/.test(error.message) ? error.message : "The PIN couldn't be saved. Ask for a new link." };
  if (!uid) return { ok: false, error: "This link doesn't work. Ask for a new one." };
  const admin = createAdminClient();
  const { data: got } = await admin.auth.admin.getUserById(uid as unknown as string);
  const { data: link } = await core.from("password_set_link").select("school_id, created_by").eq("user_id", uid as unknown as string).order("id", { ascending: false }).limit(1).maybeSingle();
  const h = await headers();
  if (link?.school_id) {
    await admin.rpc("access_log_security" as never, {
      p_school: link.school_id, p_actor: link.created_by ?? null, p_target: got.user?.email ?? "", p_action: "PIN set", p_label: "A person set their PIN with the link",
      p_ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, p_ua: h.get("user-agent"), p_country: h.get("cf-ipcountry"),
    } as never);
  }
  return { ok: true };
}
