"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { adminAuth, coreService } from "@/lib/auth/service";
import { serviceClient } from "@/lib/service";
import { friendly } from "@/lib/format";
import { ROLE_INFO } from "@/lib/roles";
import type { ActionResult } from "@/components/action-form";
import { customHost } from "@/lib/web-address";

// Every action runs with the signed-in person's own session, so plc.grant_role / plc.revoke_role / plc.person_access decide
// who may do what; the checks here only give clearer messages.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ROLE_INFO.map((r) => r.code).filter((c) => c !== "owner");
const list = (s: string) => [...new Set(s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean))].slice(0, 50);

export async function grantRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const email = str(f, "email").toLowerCase();
  const role = str(f, "role");
  if (!EMAIL.test(email)) return { error: "Enter the person's email address." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  // the IT coordinator (0978): coordinator, faculty coordinator and viewer; plc.grant_role decides again
  if (!(ctx.isOwner || (ctx.isHead && role !== "tpo_head") || (ctx.it && role !== "tpo_head"))) return { error: role === "tpo_head" ? "Only the account owner can make a TPO head." : "Only a TPO head can give roles." };
  const scope: Record<string, unknown> = {};
  if (role === "coordinator") {
    const programmes = list(str(f, "programmes")), campuses = f.getAll("campuses").map(String).filter(Boolean);
    if (programmes.length) scope.programmes = programmes;
    if (campuses.length) scope.campuses = campuses;
  } else if (role === "faculty_coordinator") {
    const departments = f.getAll("departments").map(String).filter(Boolean), programmes = list(str(f, "programmes"));
    if (!departments.length && !programmes.length) return { error: "Choose at least one department or programme for a faculty coordinator." };
    if (departments.length) scope.departments = departments;
    if (programmes.length) scope.programmes = programmes;
  }
  // The login must exist (no password: they sign in with Google or Microsoft using this email, or get a set-password link).
  const made = await adminAuth().createUser({ email, email_confirm: true });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not add that person. Check the email address." };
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

export type AccessResult = { error?: string; ok?: string; link?: string } | null;

// A TPO head helps a team member sign in: a one-time set-password link (shown on screen, no email is sent) or a reset of a lost
// second step. The database decides first (plc.person_access writes the audit entry); only then does the server act.
export async function personAccess(_: AccessResult, f: FormData): Promise<AccessResult> {
  const { db, org, isHead, userId } = await getCtx();
  if (!isHead) return { error: "Only a TPO head can do this." };
  const target = String(f.get("user_id") ?? "");
  const action = String(f.get("action") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(target) || !["set_password_link", "reset_2step"].includes(action)) return { error: "Not found." };
  const { data: reason, error } = await loose(db).rpc("person_access", { p_org: org.id, p_target: target, p_action: action });
  if (error) return { error: "That could not be done. Try again." };
  if (reason) return { error: String(reason) };
  const svc = coreService();
  if (action === "set_password_link") {
    // review 1, C1: the login becomes NOT email-proven and is bound to this institution before the link exists
    const { data: prep, error: pe } = await serviceClient("plc").rpc("pw_link_prepare", { p_org: org.id, p_email: null, p_kind: "team", p_user: target });
    const why = (prep as { user_id?: string; error?: string } | null)?.error;
    if (pe || !(prep as { user_id?: string } | null)?.user_id) return { error: why === "elsewhere" ? "This email or login is also used outside this institution. The person should sign in with Google or Microsoft." : why === "provider" ? "This person signs in with Google or Microsoft, so there is nothing to set up here." : "The link could not be made." };
    const { data: token, error: e } = await svc.rpc("password_set_issue", { p_user: target, p_by: userId });
    if (e || !token) return { error: "The link could not be made." };
    let host = (await headers()).get("host") ?? "";
    // made on the organisation's own address (0901): the link still goes through our fixed address, which sends the person
    // back to the organisation's main address once the password is set
    if (await customHost(host)) host = `placement${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;
    return { ok: "Link made. It works once, for 24 hours.", link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/set-password/${token}?org=${org.id}` };
  }
  const { error: e2 } = await svc.rpc("mfa_reset", { p_user: target, p_keep: null });
  if (e2) return { error: "The reset could not be done." };
  return { ok: "Second step removed. They set up a new one at their next sign-in." };
}
