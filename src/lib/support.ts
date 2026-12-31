import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getVerifiedClaims } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SECOND_STEP_COOKIE, stepProofValid } from "@/lib/auth/two-step";
import { IS_SANDBOX_BUILD, sandboxReady } from "@/lib/sandbox";

// Who is using the company console (1001): a member of our team with one or more roles. What each role may do lives in
// the database (console.role_perm); core.console_whoami hands this person's permissions over once per request, and every
// page and action checks them here, while the database functions check them again themselves. Every member must have
// passed a second step (an authenticator code, or a passkey) in this session, even after Google or Microsoft.
export type Perm =
  | "dashboard" | "inst.list" | "inst.all" | "inst.assigned" | "inst.manage" | "inst.setup"
  | "billing.view" | "billing.manage" | "accounts" | "links.view" | "links.manage"
  | "tickets.all" | "tickets.assigned" | "closures" | "health"
  | "sales.all" | "sales.own" | "sales.card" | "sales.approve" | "sales.audit"
  | "team.view" | "team.manage" | "team.owners" | "activity" | "settings"
  | "money.view" | "money.manage" | "golive"
  | "onboard.view" | "onboard.manage" | "cust.health" | "owner.dash" | "features.view" | "features.manage";

export type ConsoleUser = {
  email: string; name: string; memberId: number; roles: string[]; perms: Perm[];
  /** the support_officer row (people who hold leads and assigned institutions) */
  officerId: number | null; breakGlass: boolean; discountLimit: number | null;
  /** sees only some institutions (Customer success, Onboarding): what they open goes into each institution's access log */
  scoped: boolean;
};

type Who = { id: number; email: string; name: string; roles: string[]; perms: Perm[]; officer_id: number | null; break_glass: boolean; discount_limit: number | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const core = () => (createAdminClient() as any).schema("core");

const whoami = cache(async (email: string): Promise<Who | null> => {
  const { data, error } = await core().rpc("console_whoami", { p_email: email });
  return error ? null : ((data ?? null) as Who | null);
});

/** Has this session passed the second step? (aal2 = an authenticator code; or our passkey proof for this session.) */
async function stepDone(claims: Record<string, unknown>): Promise<boolean> {
  if (claims.aal === "aal2") return true;
  if (await stepProofValid((await cookies()).get(SECOND_STEP_COOKIE)?.value, claims.session_id as string | undefined)) return true;
  // the demo environment's one-click sign-in (a one-time token session) skips it, so each role can be tried there
  const amr = Array.isArray(claims.amr) ? (claims.amr as { method?: string }[]) : [];
  return IS_SANDBOX_BUILD && amr.some((a) => a?.method === "otp" || a?.method === "magiclink") && (await sandboxReady());
}

export type ConsoleState =
  | { state: "out" }
  | { state: "none"; email: string }
  | { state: "step"; email: string; userId: string; user: ConsoleUser }
  | { state: "ok"; user: ConsoleUser };

export const consoleState = cache(async (): Promise<ConsoleState> => {
  const claims = await getVerifiedClaims();
  const email = (claims?.email as string | undefined)?.trim().toLowerCase();
  if (!claims?.sub || !email) return { state: "out" };
  const w = await whoami(email);
  if (!w) return { state: "none", email };
  const perms = (w.perms ?? []) as Perm[];
  const user: ConsoleUser = {
    email, name: w.name, memberId: Number(w.id), roles: w.roles ?? [], perms, officerId: w.officer_id == null ? null : Number(w.officer_id),
    breakGlass: !!w.break_glass, discountLimit: w.discount_limit == null ? null : Number(w.discount_limit),
    scoped: !perms.includes("inst.all") && perms.includes("inst.assigned"),
  };
  return (await stepDone(claims)) ? { state: "ok", user } : { state: "step", email, userId: String(claims.sub), user };
});

/** The signed-in console member who has passed the second step, or null. Cached per request. */
export const getConsoleUser = cache(async (): Promise<ConsoleUser | null> => {
  const s = await consoleState();
  return s.state === "ok" ? s.user : null;
});

export const can = (u: ConsoleUser | null | undefined, ...perms: Perm[]) => !!u && perms.some((p) => u.perms.includes(p));

/** For pages: the member, if they have any of these permissions; otherwise back to the console home. */
export async function requirePerm(...perms: Perm[]): Promise<ConsoleUser> {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  if (!can(u, ...perms)) redirect("/console?denied=1");
  return u;
}

/** Where the request comes from: IP, this session (its named device), browser. */
async function origin() {
  const h = await headers();
  const claims = await getVerifiedClaims();
  return {
    ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    session: (claims?.session_id as string | undefined) ?? null,
    agent: h.get("user-agent")?.slice(0, 300) ?? null,
  };
}

/** A core.* call whose own activity-log lines get this request's IP and device (1002: sent as headers, recorded only). */
export async function consoleRpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: { message: string } | null }> {
  const o = await origin().catch(() => ({ ip: null, session: null, agent: null }));
  let q = core().rpc(fn, args);
  if (o.ip) q = q.setHeader("x-console-ip", o.ip);
  if (o.session) q = q.setHeader("x-console-session", o.session);
  if (o.agent) q = q.setHeader("x-console-agent", o.agent.replace(/[^\x20-\x7e]/g, ""));
  const { data, error } = await q;
  return { data: (data ?? null) as T | null, error: error ? { message: String(error.message ?? "error") } : null };
}

/** One line in the console's activity log (best effort; never blocks the action). */
export async function logActivity(u: { email: string } | null, area: string, action: string, target?: string | null, detail?: Record<string, unknown> | null, ok = true) {
  if (!u) return;
  try {
    const o = await origin();
    await core().rpc("console_log", {
      p_email: u.email, p_area: area, p_action: action, p_target: target ?? null, p_detail: detail ?? null, p_ok: ok,
      p_ip: o.ip, p_session: o.session, p_user_agent: o.agent,
    });
  } catch { /* logging never blocks the console */ }
}

/** For actions: the member if allowed (the action is logged), else null (the refusal is logged). */
export async function gate(perm: Perm | Perm[], area: string, action: string, target?: string | null, detail?: Record<string, unknown> | null): Promise<ConsoleUser | null> {
  const u = await getConsoleUser();
  if (!u) return null;
  const ok = can(u, ...(Array.isArray(perm) ? perm : [perm]));
  await logActivity(u, area, ok ? action : `refused: ${action}`, target, detail, ok);
  return ok ? u : null;
}

export type SupportGrant = { grantId: number; canWrite: boolean; expiresAt: string; officerName: string };

/** The support officer's live grant at a school, or null. Owners don't need one. */
export const getSupportGrant = cache(async (email: string, schoolId: number): Promise<SupportGrant | null> => {
  const admin = createAdminClient();
  const { data } = await admin.rpc("support_access_for" as never, { p_email: email, p_school: schoolId } as never);
  const r = ((data ?? []) as { grant_id: number; can_write: boolean; expires_at: string; officer_name: string }[])[0];
  return r ? { grantId: Number(r.grant_id), canWrite: !!r.can_write, expiresAt: r.expires_at, officerName: r.officer_name } : null;
});

/** Write one support action into the institution's access log (best effort). */
export async function logSupport(email: string, schoolId: number, kind: "view" | "change" | "export", label: string, detail?: Record<string, unknown>) {
  try {
    await createAdminClient().rpc("support_log_activity" as never, { p_email: email, p_school: schoolId, p_kind: kind, p_label: label, p_detail: detail ?? null } as never);
  } catch { /* logging never blocks the console */ }
}

/** May this person read this school's data? (1001 core.csm_can_see: Owner / Admin everywhere, CSM / Onboarding where assigned.) */
export const isAssigned = cache(async (email: string, schoolId: number): Promise<boolean> => {
  const { data } = await core().rpc("csm_can_see", { p_email: email, p_school: schoolId });
  return data === true;
});

/** May the signed-in console member read this school? Owner / Admin always; Customer success and Onboarding where assigned
 *  (owner, 10 Dec 2026: our CSM sees everything of their institutions; every view goes into the institution's access log). */
export async function consoleCanRead(schoolId: number): Promise<ConsoleUser | null> {
  const u = await getConsoleUser();
  if (!u) return null;
  if (can(u, "inst.all")) return u;
  return can(u, "inst.assigned") && (await isAssigned(u.email, schoolId)) ? u : null;
}

/** May the signed-in console member change this school? Owner / Admin always; Onboarding at an assigned institution (set-up);
 *  Customer success while the institution's grant allows changes (0265). */
export async function consoleCanWrite(schoolId: number): Promise<ConsoleUser | null> {
  const u = await getConsoleUser();
  if (!u) return null;
  if (can(u, "inst.manage")) return u;
  if (can(u, "inst.setup") && (await isAssigned(u.email, schoolId))) return u;
  if (!can(u, "inst.assigned")) return null;
  const g = await getSupportGrant(u.email, schoolId);
  return g?.canWrite ? u : null;
}
