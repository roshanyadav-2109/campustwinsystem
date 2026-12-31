import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";

export const ORG_COOKIE = "alum_org";

export type Org = { id: string; name: string };
export type Role = "admin" | "editor" | "member";
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };
export type Ctx = {
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  /** Database answer of alum.role(): admin (owner, admin member, office admin, platform owner), editor (any other office role) or member (verified alumnus). */
  role: Role;
  /** May write alumni office data (alum.is_staff): not a viewer or moderator alone. */
  isStaff: boolean;
  /** Any office role at all (alum.is_office): read-only screens such as reports. */
  isOffice: boolean;
  isAdmin: boolean;
  memberId: number | null;
  /** The person's own alumnus record: pending, verified or rejected (null = no record). */
  memberStatus: string | null;
  setUp: boolean;
  joinCode: string | null;
  /** Every office role the person holds here: owner, office_admin, finance, chapter_admin, batch_admin, moderator, viewer. */
  roles: string[];
  hasAny: (r: string[]) => boolean;
  isOwner: boolean;
  isOfficeAdmin: boolean;
  isFinance: boolean;
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
  /** Trust groups whose alumni figures this person may see (0898); empty for almost everyone. */
  groups: GroupRef[];
  /** The institution's IT coordinator (0970/0977): settings and fixes, never data. Not a role: every data rule still refuses them. */
  it: boolean;
  /** The IT coordinator with no Alumni role and no alumnus record: sees only the IT menu. */
  itOnly: boolean;
};
export type GroupRef = { id: number; name: string; owner: string };

// Who is signed in, which institution's alumni network is open, and what they may do. Two database calls.
export const getCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  // A password session that has not passed its second step sees nothing (the database also answers "nobody").
  if (await isPending(claims?.claims as never)) redirect("/verify-2step");

  const cookieOrg = (await cookies()).get(ORG_COOKIE)?.value;
  // Group view (0898) is asked alongside, so it adds no wait; a failure just hides it.
  const [{ data: list }, guess, groupList] = await Promise.all([
    loose(db).rpc("my_org_list"),
    cookieOrg && /^[0-9a-f-]{36}$/i.test(cookieOrg) ? loose(db).rpc("my_context", { p_org: cookieOrg }) : Promise.resolve({ data: null }),
    loose(db).rpc("group_mine").then((r) => r.data, () => null),
  ]);
  const orgs: Org[] = ((list ?? []) as { id: string; name: string }[]).map((r) => ({ id: r.id, name: r.name }));
  if (!orgs.length) redirect("/no-access");
  const org = orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
  const c = org.id === cookieOrg && guess.data ? guess.data : (await loose(db).rpc("my_context", { p_org: org.id })).data;
  if (!c) redirect("/no-access");

  const r: Role = c.role === "admin" ? "admin" : c.role === "editor" ? "editor" : "member";
  const roles = (c.roles ?? []) as string[];
  const bill = c.billing ?? {};
  const billing: BillingState = {
    status: bill.status ?? null, writable: bill.writable !== false, planName: bill.plan_name ?? null,
    trialDaysLeft: bill.trial_days_left ?? null, platformOwner: !!bill.platform_owner,
  };
  const office = r === "admin" || r === "editor";
  const it = c.it === true;
  const itOnly = it && c.role == null && roles.length === 0 && c.member_id == null;
  const closed = await closedPages(org.id);
  await stopIfClosed(closed);
  return {
    closed,
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role: r,
    isStaff: typeof c.is_staff === "boolean" ? c.is_staff : office,
    isOffice: typeof c.is_office === "boolean" ? c.is_office : office,
    isAdmin: r === "admin",
    memberId: (c.member_id as number | null) ?? null, memberStatus: (c.member_status as string | null) ?? null,
    setUp: !!c.set_up, joinCode: c.join_code ?? null,
    roles, hasAny: (l) => l.some((x) => roles.includes(x)),
    isOwner: roles.includes("owner"), isOfficeAdmin: roles.includes("office_admin") || roles.includes("owner"),
    isFinance: roles.includes("finance") || roles.includes("owner"),
    billing, readOnly: !billing.writable,
    groups: (Array.isArray(groupList) ? groupList : []) as GroupRef[],
    it, itOnly,
  };
});

export async function requireSetUp(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.setUp) redirect("/home");
  return ctx;
}

// Office people who may write alumni data (not viewers or moderators alone).
export async function requireStaff(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isStaff) redirect("/home");
  return ctx;
}

// Any office role: read-only screens.
export async function requireOffice(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isOffice) redirect("/home");
  return ctx;
}

// Office admins (and the owner, and the platform owner): configuration pages.
export async function requireAdmin(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isAdmin) redirect("/home");
  return ctx;
}

// Settings the IT coordinator may also change (0977): API keys and webhooks. The database decides (alum.it_config).
export async function requireConfig(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isAdmin && !ctx.it) redirect("/home");
  return ctx;
}

// The IT pages: the IT coordinator, or the owner and office admins (who may also open Issues and tickets to Eternity).
export async function requireIt(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.it && !ctx.isOwner && !ctx.isAdmin) redirect("/home");
  return ctx;
}

// Owner, office admin or the IT coordinator: the settings shell and team and roles (each page guards itself).
export async function requireSettingsShell(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isOfficeAdmin && !ctx.isAdmin && !ctx.it) redirect("/home");
  return ctx;
}

// Owner only: plan, billing, who has access.
export async function requireOwner(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.billing.platformOwner) redirect("/home");
  return ctx;
}

// Owner or office admin: settings, roles, audit trail, access log.
export async function requireOwnerOrAdmin(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isOfficeAdmin && !ctx.isAdmin) redirect("/home");
  return ctx;
}

// Finance role (or the owner): gateway, donations with PAN.
export async function requireFinance(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isFinance && !ctx.billing.platformOwner) redirect("/home");
  return ctx;
}

// Eternity's own team (the console).
export async function requireOperator(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
