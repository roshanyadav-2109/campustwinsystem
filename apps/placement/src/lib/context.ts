import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";
import { hostOrg } from "@/lib/web-address";

export const ORG_COOKIE = "plc_org";

export type Org = { id: string; name: string };
/** Highest office role (plc.role): null for students and recruiters. */
export type OfficeRole = "tpo_head" | "coordinator" | "faculty_coordinator" | "viewer" | null;
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };
export type Ctx = {
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  role: OfficeRole;
  /** Every office role held here: owner, tpo_head, coordinator, faculty_coordinator, viewer. */
  roles: string[];
  hasAny: (r: string[]) => boolean;
  isOwner: boolean;
  /** TPO head (or the owner): settings, team, policy, overrides. */
  isHead: boolean;
  /** May write office data (TPO head or coordinator). Faculty coordinators write only through their own screens. */
  isStaff: boolean;
  isFaculty: boolean;
  /** Any office role at all (read screens and reports). */
  isOffice: boolean;
  /** The person's own plc.student id here (package B), or null. */
  studentId: number | null;
  /** The person's own plc.recruiter_user id here (package E), or null. */
  recruiterId: number | null;
  isStudent: boolean;
  isRecruiter: boolean;
  setUp: boolean;
  brand: { name: string; colour: string; hasLogo: boolean; logoVersion: number; kind: string | null };
  /** The institution's campuses and departments (Settings): the vocabulary of scopes, imports and filters. */
  campuses: string[];
  departments: string[];
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
  /** Trust groups whose placement figures this person may see (0898); empty for almost everyone. */
  groups: GroupRef[];
  /** The institution's IT coordinator (0970/0978): settings and fixes, never data. Not a role: every data rule still refuses them. */
  it: boolean;
  /** The IT coordinator with no Placement role (not office, student or recruiter here): sees only the IT menu. */
  itOnly: boolean;
};
export type GroupRef = { id: number; name: string; owner: string };

// Who is signed in, which institution is open, and what they may do. Two database calls (my_org_list, my_context).
export const getCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  if (await isPending(claims?.claims as never)) redirect("/verify-2step");

  // On an organisation's own address (0901) that organisation is the one open, whatever the cookie says.
  const own = await hostOrg();
  const cookieOrg = own ?? (await cookies()).get(ORG_COOKIE)?.value;
  // Group view (0898) is asked alongside, so it adds no wait; a failure just hides it.
  const [{ data: list }, guess, groupList] = await Promise.all([
    loose(db).rpc("my_org_list"),
    cookieOrg && /^[0-9a-f-]{36}$/i.test(cookieOrg) ? loose(db).rpc("my_context", { p_org: cookieOrg }) : Promise.resolve({ data: null }),
    loose(db).rpc("group_mine").then((r) => r.data, () => null),
  ]);
  const all: Org[] = ((list ?? []) as { id: string; name: string }[]).map((r) => ({ id: r.id, name: r.name }));
  const orgs = own ? all.filter((o) => o.id === own) : all;
  if (!orgs.length) redirect("/no-access");
  const org = orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
  const c = org.id === cookieOrg && guess.data ? guess.data : (await loose(db).rpc("my_context", { p_org: org.id })).data;
  if (!c) redirect("/no-access");

  const roles = (c.roles ?? []) as string[];
  const bill = c.billing ?? {};
  const billing: BillingState = {
    status: bill.status ?? null, writable: bill.writable !== false, planName: bill.plan_name ?? null,
    trialDaysLeft: bill.trial_days_left ?? null, platformOwner: !!bill.platform_owner,
  };
  const role = (c.role ?? null) as OfficeRole;
  const b = c.brand ?? {};
  const closed = await closedPages(org.id);
  await stopIfClosed(closed);
  return {
    closed,
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role, roles, hasAny: (l) => l.some((x) => roles.includes(x)),
    isOwner: roles.includes("owner"),
    isHead: role === "tpo_head",
    isStaff: role === "tpo_head" || role === "coordinator",
    isFaculty: roles.includes("faculty_coordinator"),
    isOffice: role !== null,
    studentId: (c.student_id as number | null) ?? null,
    recruiterId: (c.recruiter_id as number | null) ?? null,
    isStudent: c.student_id != null,
    isRecruiter: c.recruiter_id != null,
    setUp: !!c.set_up,
    brand: { name: b.name ?? org.name, colour: b.colour ?? "#1f2937", hasLogo: !!b.has_logo, logoVersion: Number(b.logo_version ?? 0), kind: b.kind ?? null },
    campuses: (c.campuses ?? []) as string[],
    departments: (c.departments ?? []) as string[],
    billing, readOnly: !billing.writable,
    groups: (Array.isArray(groupList) ? groupList : []) as GroupRef[],
    it: c.it === true,
    itOnly: c.it === true && role === null && roles.length === 0 && c.student_id == null && c.recruiter_id == null,
  };
});

// Any office role: read screens and reports.
export async function requireOffice(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOffice) redirect("/home");
  return ctx;
}
// TPO head or coordinator: office data entry.
export async function requireStaff(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/home");
  return ctx;
}
// TPO head (or the owner): settings, team, audit trail, access log, billing page, policy.
export async function requireHead(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isHead) redirect("/home");
  return ctx;
}
// Settings the IT coordinator may also change (0978): institution settings, email sender, API keys and webhooks.
// The database decides (plc.it_config); this only opens the page.
export async function requireConfig(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isHead && !ctx.it) redirect("/home");
  return ctx;
}
// The IT pages: the IT coordinator, or the TPO head / owner (who may also open Issues and tickets to Eternity).
export async function requireIt(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.it && !ctx.isOwner && !ctx.isHead) redirect("/home");
  return ctx;
}
// The settings shell and team and roles: the TPO head or the IT coordinator (each page guards itself).
export async function requireSettingsShell(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isHead && !ctx.it) redirect("/home");
  return ctx;
}
// Owner only: plan changes.
export async function requireOwner(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner) redirect("/home");
  return ctx;
}
// A student of this institution (their own pages under /s).
export async function requireStudent(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isStudent) redirect("/home");
  return ctx;
}
// A recruiter login of this institution (pages under /r).
export async function requireRecruiter(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isRecruiter) redirect("/home");
  return ctx;
}
