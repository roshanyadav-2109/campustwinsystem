"use server";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import type { ActionResult } from "@/components/action-form";

// HR Head (or the account owner) on an employee's record. Both checks, and the log entry, are made by the database.
export async function makeSetPasswordLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(f.get("employee"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Person not found." };
  if (!(ctx.isHrHead || ctx.isOwner)) return { error: "Only an HR Head or the account owner can do this." };
  let { data: userId, error } = await loose(ctx.db).rpc("setpw_link_check", { p_employee: id });
  if (!error && userId === null) {
    // a new person with no login yet: make one (no password, nobody can sign in with it), link it to the record, ask again
    const { data: emp } = await loose(ctx.db).from("employee").select("email").eq("id", id).eq("org_id", ctx.org.id).maybeSingle();
    const email = String(emp?.email ?? "").trim().toLowerCase();
    if (!email) return { error: "Add this person's email to the record first." };
    const core = serviceClient("core");
    const made = await core.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: email.split("@")[0] } });
    if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "The login could not be made. Please try again." };
    await serviceClient("hr").from("employee").update({ email }).eq("id", id).eq("org_id", ctx.org.id);
    ({ data: userId, error } = await loose(ctx.db).rpc("setpw_link_check", { p_employee: id }));
  }
  if (error || typeof userId !== "string") return { error: friendly(error?.message) };
  // the database has checked who may and written the log; the link itself is made here (24 hours, once, hash only)
  const { data: token, error: e2 } = await serviceClient("hr").rpc("setpw_issue" as never, { p_user: userId, p_by: ctx.userId } as never);
  if (e2 || typeof token !== "string") return { error: "The link could not be made. Please try again." };
  const host = (await headers()).get("host") ?? "";
  return { ok: `https://${host}/set-password/${token}` };
}

export async function resetTwoStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(f.get("employee"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Person not found." };
  if (!(ctx.isHrHead || ctx.isOwner)) return { error: "Only an HR Head or the account owner can do this." };
  const { data, error } = await loose(ctx.db).rpc("mfa_reset_check", { p_employee: id });
  if (error || typeof data !== "string") return { error: friendly(error?.message) };
  // removes authenticators and backup codes (and any CampusTwin passkey on the same login), and ends the person's sessions
  const { error: e2 } = await serviceClient("core").rpc("mfa_reset" as never, { p_user: data, p_keep: null } as never);
  if (e2) return { error: "The reset did not finish. Please try again." };
  return { ok: "2-step reset. They set it up again the next time they sign in." };
}
