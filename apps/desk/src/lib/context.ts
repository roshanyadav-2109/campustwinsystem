import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";

export const ORG_COOKIE = "desk_org";

export type Org = { id: string; name: string };
export type Role = "admin" | "agent";
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };
export type Ctx = {
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  /** Database answer of desk.role(): admin (owner, admin member, desk admin, platform owner) or agent (any other role). */
  role: Role;
  isAdmin: boolean;
  setUp: boolean;
  publicCode: string | null;
  /** Every role the person holds here: owner, desk_admin, team_lead, agent, committee_member, ombudsperson, viewer. */
  roles: string[];
  hasAny: (r: string[]) => boolean;
  isOwner: boolean;
  isDeskAdmin: boolean;
  isLead: boolean;
  /** May create and reply on ordinary tickets (not viewer, committee member or ombudsperson alone), and billing allows writes. */
  canWork: boolean;
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
  /** Finance trust groups this person may see group-wide Desk figures for (0878); empty for almost everyone. */
  groups: GroupRef[];
  /** The institution's IT coordinator (0970/0976): settings and fixes, never data. Not a role: every data rule still refuses them. */
  it: boolean;
  /** The IT coordinator with no Desk role of their own: sees only the IT menu. */
  itOnly: boolean;
};
export type GroupRef = { id: number; name: string; owner: string };

// Who is signed in, which organisation's help desk is open, and what they may do. Two database calls.
export const getCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  // A password session that has not passed its second step sees nothing (the database also answers "nobody").
  if (await isPending(claims?.claims as never)) redirect("/verify-2step");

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

  const r: Role = c.role === "admin" ? "admin" : "agent";
  // (an IT coordinator with no role gets role null from the database; isAdmin stays false and no data line shows)
  const roles = (c.roles ?? []) as string[];
  const bill = c.billing ?? {};
  const billing: BillingState = {
    status: bill.status ?? null, writable: bill.writable !== false, planName: bill.plan_name ?? null,
    trialDaysLeft: bill.trial_days_left ?? null, platformOwner: !!bill.platform_owner,
  };
  const it = c.it === true;
  const itOnly = it && c.role == null && roles.length === 0;
  const works = r === "admin" || roles.some((x) => ["agent", "team_lead", "desk_admin", "owner"].includes(x));
  // Group view (0878): asked only for admins, leads and viewers (head-office people); a failure just hides it.
  const groups: GroupRef[] = r === "admin" || roles.some((x) => ["owner", "desk_admin", "team_lead", "viewer"].includes(x))
    ? (((await loose(db).rpc("group_mine", { p_org: org.id }).then((x) => x.data, () => null)) ?? []) as GroupRef[])
    : [];
  const closed = await closedPages(org.id);
  await stopIfClosed(closed);
  return {
    closed,
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role: r, isAdmin: r === "admin", setUp: !!c.set_up, publicCode: c.public_code ?? null,
    roles, hasAny: (l) => l.some((x) => roles.includes(x)),
    isOwner: roles.includes("owner"), isDeskAdmin: roles.includes("desk_admin") || roles.includes("owner"),
    isLead: roles.includes("team_lead") || roles.includes("desk_admin") || roles.includes("owner"),
    canWork: works && billing.writable,
    billing, readOnly: !billing.writable, groups, it, itOnly,
  };
});

export async function requireSetUp(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.setUp) redirect("/home");
  return ctx;
}

// Desk admins (and the owner, and the platform owner): configuration pages.
export async function requireAdmin(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isAdmin) redirect("/home");
  return ctx;
}

// Configuration the IT coordinator may also change (0976): request types, forms, teams, service levels, hours, holidays,
// email, developer. The database decides row by row (desk.it_config); this only opens the page.
export async function requireConfig(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isAdmin && !ctx.it) redirect("/home");
  return ctx;
}

// The IT pages: the IT coordinator, or the desk's owner and admins (who may also open Issues and tickets to Eternity).
export async function requireIt(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.it && !ctx.isOwner && !ctx.isAdmin) redirect("/home");
  return ctx;
}

// Owner only: plan, billing, who has access.
export async function requireOwner(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.billing.platformOwner) redirect("/home");
  return ctx;
}

// Owner, desk admin or the IT coordinator: the settings shell, people and roles, campus links (each page guards itself).
export async function requireSettingsShell(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isDeskAdmin && !ctx.isAdmin && !ctx.it) redirect("/home");
  return ctx;
}

// Owner or desk admin: settings, roles, audit trail, access log.
export async function requireOwnerOrAdmin(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isDeskAdmin && !ctx.isAdmin) redirect("/home");
  return ctx;
}

// Someone who may change ordinary tickets.
export async function requireWorker(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.canWork) redirect("/home");
  return ctx;
}

// Eternity's own team (the console).
export async function requireOperator(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
