"use server";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { coreService } from "@/lib/auth/service";

export type AccessResult = { error?: string; ok?: string; link?: string } | null;

// An organisation admin helps a person of theirs sign in. The database decides first (core.app_person_access: caller
// is this organisation's admin, the person belongs here and nowhere else, and it writes the audit entry); only then
// does the server act with the service role. No email is sent: the link is shown on screen.
export async function personAccess(_: AccessResult, f: FormData): Promise<AccessResult> {
  const { db, org, isAdmin, userId } = await getCtx();
  if (!isAdmin) return { error: "Only an administrator can do this." };
  const target = String(f.get("user_id") ?? "");
  const action = String(f.get("action") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(target) || !["set_password_link", "reset_2step"].includes(action)) return { error: "Not found." };
  // a password link would let whoever makes it sign in as that person, so only the account owner makes one
  const { isOwner } = await getCtx();
  if (action === "set_password_link" && !isOwner) return { error: "Only the account owner can make a password link." };
  const { data: reason, error } = await db.rpc("person_access" as never, { p_org: org.id, p_target: target, p_action: action } as never);
  if (error) return { error: "That could not be done. Try again." };
  if (reason) return { error: String(reason) };
  const svc = coreService();
  if (action === "set_password_link") {
    const { data: token, error: e } = await svc.rpc("password_set_issue", { p_user: target, p_by: userId });
    if (e || !token) return { error: "The link could not be made." };
    const host = (await headers()).get("host") ?? "";
    return { ok: "Link made. It works once, for 24 hours.", link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/set-password/${token}` };
  }
  const { error: e2 } = await svc.rpc("mfa_reset", { p_user: target, p_keep: null });
  if (e2) return { error: "The reset could not be done." };
  return { ok: "Second step removed. They set up a new one at their next sign-in." };
}
