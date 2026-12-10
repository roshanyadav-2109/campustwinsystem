"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { adminAuth } from "@/lib/auth/service";
import { friendly } from "@/lib/format";
import { ROLE_INFO } from "@/lib/roles";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in person's own database session, so desk.grant_role / desk.revoke_role decide who may
// give or take which role; the checks here only give clearer messages.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ROLE_INFO.map((r) => r.code).filter((c) => c !== "owner");

export async function grantRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const email = str(f, "email").toLowerCase();
  const role = str(f, "role");
  if (!EMAIL.test(email)) return { error: "Enter the person's email address." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  const ownerOnly = role === "desk_admin";
  // the IT coordinator (0976): team lead, agent and viewer only; desk.grant_role decides again (and refuses protected logins)
  const itMay = ctx.it && ["team_lead", "agent", "viewer"].includes(role);
  if (!(ctx.isOwner || (ctx.isDeskAdmin && !ownerOnly) || itMay)) {
    return { error: ownerOnly ? "Only the account owner can make a desk admin." : ctx.it ? "Committee roles are given by a desk admin or the account owner." : "Only the account owner or a desk admin can give roles." };
  }
  // Make sure the login exists first (the person signs in with Google or Microsoft using this email, or you make a
  // set-password link below), so the answer is the same whether or not the email was known before.
  const made = await adminAuth().createUser({ email, email_confirm: true });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not add that person. Check the email address." };
  const { error } = await loose(ctx.db).rpc("grant_role", { p_org: ctx.org.id, p_email: email, p_role: role });
  return error ? { error: friendly(error.message) } : done("Role given.");
}

export async function revokeRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const user = str(f, "user");
  const role = str(f, "role");
  if (!/^[0-9a-f-]{36}$/.test(user) || !ROLES.includes(role)) return { error: "Role not found." };
  const { error } = await loose(ctx.db).rpc("revoke_role", { p_org: ctx.org.id, p_user: user, p_role: role });
  return error ? { error: friendly(error.message) } : done("Role removed.");
}
