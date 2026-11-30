import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";

export const ORG_COOKIE = "fin_org";

export type Org = { id: string; name: string };
export type Role = "admin" | "accountant" | "viewer";
export type Ctx = {
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  role: Role;
  canWrite: boolean;
  isAdmin: boolean;
  setUp: boolean;
  /** Package A: every role the person holds here (owner, finance_head, accountant, cashier, approver, auditor, viewer). */
  roles: string[];
  hasAny: (r: string[]) => boolean;
  isOwner: boolean;
  isHead: boolean;
  isApprover: boolean;
  isAuditor: boolean;
  isCashier: boolean;
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
};
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };

// Who is signed in, which organisation's books are open, and what they may do.
export const getCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  // A password session that has not passed its second step sees nothing (the database also answers "nobody").
  if (await isPending(claims?.claims as never)) redirect("/verify-2step");

  // The organisations (with their brand names) and the chosen one's whole context, in two calls.
  const cookieOrg = (await cookies()).get(ORG_COOKIE)?.value;
  const [{ data: list }, guess] = await Promise.all([
    loose(db).rpc("my_org_list"),
    cookieOrg && /^[0-9a-f-]{36}$/i.test(cookieOrg) ? loose(db).rpc("my_context", { p_org: cookieOrg }) : Promise.resolve({ data: null }),
  ]);
  const orgs: Org[] = ((list ?? []) as { id: string; name: string }[]).map((r) => ({ id: r.id, name: r.name }));
  if (!orgs.length) redirect("/no-access");
  const org = orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
  const c = org.id === cookieOrg && guess.data ? guess.data : (await loose(db).rpc("my_context", { p_org: org.id })).data;
  if (!c) redirect("/no-access");

  const r = ((c.role as Role | null) ?? "viewer");
  const roles = ((c.roles ?? []) as string[]);
  const bill = c.billing ?? {};
  const billing: BillingState = {
    status: bill.status ?? null, writable: bill.writable !== false, planName: bill.plan_name ?? null,
    trialDaysLeft: bill.trial_days_left ?? null, platformOwner: !!bill.platform_owner,
  };
  return {
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role: r, canWrite: (r === "admin" || r === "accountant") && billing.writable, isAdmin: r === "admin", setUp: !!c.set_up,
    roles, hasAny: (list2) => list2.some((x) => roles.includes(x)),
    isOwner: roles.includes("owner"), isHead: roles.includes("finance_head"), isApprover: roles.includes("approver"),
    isAuditor: roles.includes("auditor"), isCashier: roles.includes("cashier"),
    billing, readOnly: !billing.writable,
  };
});

// Pages that need the books set up; admins are sent to set them up, others told to wait.
export async function requireBooks(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.setUp) redirect("/setup");
  return ctx;
}

export async function requireWriter(): Promise<Ctx> {
  const ctx = await requireBooks();
  if (!ctx.canWrite) redirect("/home");
  return ctx;
}

export async function requireAdmin(): Promise<Ctx> {
  const ctx = await requireBooks();
  if (!ctx.isAdmin) redirect("/home");
  return ctx;
}

// Owner or Finance Head: settings, billing, roles, approval rules.
export async function requireOwnerOrHead(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHead) redirect("/home");
  return ctx;
}

// Owner, Finance Head or Auditor: the audit trail.
export async function requireAuditView(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.hasAny(["owner", "finance_head", "auditor"])) redirect("/home");
  return ctx;
}

// Eternity's own team (the console).
export async function requireOperator(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
