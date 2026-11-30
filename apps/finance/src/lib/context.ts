import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, createCoreReader } from "@/lib/supabase";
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

  const { data: orgIds } = await db.rpc("my_orgs");
  const ids = (orgIds ?? []) as unknown as string[];
  if (!ids.length) redirect("/no-access");

  const { data: rows } = await createCoreReader().from("organisation").select("id, name").in("id", ids).order("name");
  const orgs: Org[] = (rows ?? []).map((r) => ({ id: r.id, name: r.name }));
  if (!orgs.length) redirect("/no-access");

  const chosen = (await cookies()).get(ORG_COOKIE)?.value;
  const org = orgs.find((o) => o.id === chosen) ?? orgs[0];

  const [{ data: role }, { count }, { data: roleList }, { data: bill }] = await Promise.all([
    db.rpc("role", { p_org: org.id }),
    db.from("settings").select("org_id", { count: "exact", head: true }).eq("org_id", org.id),
    loose(db).rpc("my_roles", { p_org: org.id }),
    loose(db).rpc("billing_brief", { p_org: org.id }),
  ]);
  const r = (role as Role | null) ?? "viewer";
  const roles = ((roleList ?? []) as string[]);
  const billing: BillingState = {
    status: bill?.status ?? null, writable: bill?.writable !== false, planName: bill?.plan_name ?? null,
    trialDaysLeft: bill?.trial_days_left ?? null, platformOwner: !!bill?.platform_owner,
  };
  return {
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role: r, canWrite: r === "admin" || r === "accountant", isAdmin: r === "admin", setUp: (count ?? 0) > 0,
    roles, hasAny: (list) => list.some((x) => roles.includes(x)),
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
