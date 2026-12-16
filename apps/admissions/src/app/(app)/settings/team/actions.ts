"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { adminAuth } from "@/lib/auth/service";
import { friendly } from "@/lib/format";
import { ROLE_INFO } from "@/lib/roles";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in person's own session, so adm.grant_role / adm.revoke_role decide who may do what (and the
// database refuses any email outside the institution's official domains); the checks here only give clearer messages.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ROLE_INFO.map((r) => r.code).filter((c) => c !== "owner");

export async function grantRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const email = str(f, "email").toLowerCase();
  const role = str(f, "role");
  if (!EMAIL.test(email)) return { error: "Enter the position account's email address." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  if (!(ctx.isOwner || (ctx.isHead && role !== "adm_head"))) return { error: role === "adm_head" ? "Only the account owner can make an admissions head." : "Only an admissions head can give roles." };
  const scope: Record<string, string[]> = {};
  if (role === "counsellor" || role === "verifier") {
    const programmes = f.getAll("programmes").map(String).filter(Boolean), campuses = f.getAll("campuses").map(String).filter(Boolean);
    if (programmes.length) scope.programmes = programmes;
    if (campuses.length) scope.campuses = campuses;
  }
  // The login must exist (no password: they sign in with Google or Microsoft using this email).
  const made = await adminAuth().createUser({ email, email_confirm: true });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not add that account. Check the email address." };
  const { error } = await loose(ctx.db).rpc("grant_role", { p_org: ctx.org.id, p_email: email, p_role: role, p_scope: scope });
  if (error?.message.includes("NO_LOGIN")) return { error: "This email has a login that has not proven its email yet. Ask the person to sign in once with Google or Microsoft, then try again." };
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
