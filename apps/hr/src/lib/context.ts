/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { requireStrong } from "@/lib/strong";

export const ORG_COOKIE = "hr_org";

export type Org = { id: string; name: string };
export type Brand = { name: string; colour: string; hasLogo: boolean; logoVersion: number; sub: string | null };
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };
export type Ctx = {
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  isAdmin: boolean;
  employeeId: number | null;
  isManager: boolean;
  /** A named leave approver, or someone an approver has handed over to: they get the Approvals link even without the manager role. */
  canDecide: boolean;
  // Phase 0: roles (owner, hr_head, hr_exec, payroll, accounts, approver, employee), branding, plan.
  roles: string[];
  isOwner: boolean;
  isHrHead: boolean;
  canSeePay: boolean;
  brand: Brand;
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
  onboardingDone: boolean;
  /** Finance trust groups this person may see group-wide HR figures for (0877); empty for almost everyone. */
  groups: GroupRef[];
  /** 0934: exam duties come from CampusTwin (the link is on, or some have arrived): shows the exam pay pages. */
  examPay: boolean;
  /** The institution's IT coordinator (0970/0974): settings and fixes, never data. */
  it: boolean;
  /** The IT coordinator with no HR role here (not even an employee): only the IT pages open. */
  itOnly: boolean;
};
export type GroupRef = { id: number; name: string; owner: string };

export class LookupFailed extends Error {
  constructor() { super("The organisation lookup failed. Please try again."); this.name = "LookupFailed"; }
}

// Runs a context lookup; on a database or network error tries once more, then gives up with LookupFailed.
// A clean answer (even an empty one) is returned as is.
async function lookup<T = any>(call: () => Promise<{ data: T; error: { message: string } | null }>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await call();
      if (!r.error) return r.data;
    } catch {
      /* network failure: tried again below */
    }
  }
  throw new LookupFailed();
}

// Everything a page needs to know about who is signed in and which
// organisation they are working in. Cached for the request. Two database calls
// (the organisations, then the whole context of the chosen one) keep it light.
// The IT coordinator with no HR role (itOnly) is answered too, but only getItCtx hands that out: getCtx sends them to /it.
const loadCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  // second step done? (the proxy checks too; this covers every page, action, API and print route that reads the context)
  await requireStrong(claims?.claims);

  // A failed lookup (network, timeout, database error) is not "no organisation": retry once, then throw so the
  // error page offers "try again". Only a clean, empty answer means the person has no organisation.
  const cookieOrg = (await cookies()).get(ORG_COOKIE)?.value;
  const [listRes, firstGuess] = await Promise.all([
    lookup(() => loose(db).rpc("my_org_list")),
    // the context of the remembered organisation is asked at the same time (the common case); the database
    // answers null for an organisation the person does not belong to
    cookieOrg && /^[0-9a-f-]{36}$/i.test(cookieOrg) ? lookup(() => loose(db).rpc("my_context", { p_org: cookieOrg })) : Promise.resolve(null),
  ]);
  const orgs: Org[] = ((listRes ?? []) as { id: string; name: string }[]).map((r) => ({ id: r.id, name: r.name }));
  if (!orgs.length) redirect("/no-access");

  const org = orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
  const c = org.id === cookieOrg && firstGuess ? firstGuess : await lookup(() => loose(db).rpc("my_context", { p_org: org.id }));
  if (!c) redirect("/no-access");
  const roles: string[] = c.roles ?? [];
  const billing: BillingState = {
    status: c.billing?.status ?? null,
    writable: c.billing?.writable !== false,
    planName: c.billing?.plan_name ?? null,
    trialDaysLeft: c.billing?.trial_days_left ?? null,
    platformOwner: !!c.billing?.platform_owner,
  };
  // Group view (0877): only HR office people can qualify, so nobody else pays for the lookup. A failure just hides it.
  const groups: GroupRef[] = roles.some((r) => ["owner", "hr_head", "hr_exec", "payroll"].includes(r))
    ? (((await loose(db).rpc("group_mine", { p_org: org.id }).then((r) => r.data, () => null)) ?? []) as GroupRef[])
    : [];

  const closed = await closedPages(org.id);
  await stopIfClosed(closed);
  return {
    closed,
    db,
    userId,
    email: (claims?.claims?.email as string | undefined) ?? null,
    org,
    orgs,
    isAdmin: !!c.is_admin,
    employeeId: (c.employee_id as number | null) ?? null,
    isManager: roles.includes("approver"),
    canDecide: !!c.can_decide,
    roles,
    isOwner: roles.includes("owner"),
    isHrHead: roles.includes("hr_head"),
    canSeePay: roles.includes("payroll") || roles.includes("hr_head") || roles.includes("accounts"),
    brand: {
      name: c.brand?.name ?? org.name,
      colour: c.brand?.colour ?? "#1f2937",
      hasLogo: !!c.brand?.has_logo,
      logoVersion: c.brand?.logo_version ?? 0,
      sub: c.brand?.sub ?? null,
    },
    billing,
    readOnly: !billing.writable,
    onboardingDone: c.onboarding_done !== false,
    groups,
    examPay: !!c.exam_pay,
    it: !!c.it,
    itOnly: !!c.it && roles.length === 0 && !c.is_admin && !billing.platformOwner,
  };
});

// Every HR page and action: a person with no HR role (the IT coordinator alone) is sent to the IT pages.
export async function getCtx(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (ctx.itOnly) redirect("/it");
  return ctx;
}

// The IT pages (and the frame around every page): the IT coordinator too, with no role.
export async function getItCtx(): Promise<Ctx> {
  return loadCtx();
}

// The IT coordinator's own pages.
export async function requireIt(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (!ctx.it) redirect("/home");
  return ctx;
}

// Pages the IT coordinator shares with HR admins (roles, campus links).
export async function requireItOrAdmin(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (!ctx.it && !ctx.isAdmin) redirect(ctx.itOnly ? "/it" : "/home");
  return ctx;
}

// Pages the IT coordinator shares with the owner and HR Head (API keys and webhooks).
export async function requireItOrHead(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (!ctx.it && !ctx.isOwner && !ctx.isHrHead) redirect(ctx.itOnly ? "/it" : "/home");
  return ctx;
}

// For pages only HR admins (or managers, where allowed) may open.
export async function requireAdmin(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/home");
  return ctx;
}

export async function requireApprover(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isAdmin && !ctx.isManager) redirect("/home");
  return ctx;
}

// Phase 0 gates. The owner and HR Head run branding, billing, roles and the access log.
export async function requireOwnerOrHead(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) redirect("/home");
  return ctx;
}

// Eternity's own team (the console).
export async function requireOperator(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
