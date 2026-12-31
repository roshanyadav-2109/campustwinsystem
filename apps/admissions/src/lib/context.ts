import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";

export const ORG_COOKIE = "adm_org";

export type Org = { id: string; name: string };
/** Highest office role (adm.role): head | counsellor | verifier | viewer. Applicants never sign in here (they use the portal). */
export type OfficeRole = "head" | "counsellor" | "verifier" | "viewer" | null;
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
  /** Every office role held here: owner, head, counsellor, verifier, viewer. */
  roles: string[];
  hasAny: (r: string[]) => boolean;
  isOwner: boolean;
  /** Admissions head (or the owner): settings, programmes, sources, team, every enquiry. */
  isHead: boolean;
  /** Works enquiries (head or counsellor). */
  isCounsellor: boolean;
  isVerifier: boolean;
  /** Any office role at all (read screens and reports). */
  isOffice: boolean;
  setUp: boolean;
  brand: { name: string; colour: string; hasLogo: boolean; logoVersion: number; kind: string | null };
  campuses: string[];
  departments: string[];
  /** The address of the public enquiry form and applicant portal: /enquire/<code>, /apply/<code>. */
  publicCode: string | null;
  billing: BillingState;
  /** True once the trial or plan has ended: everything can be read, nothing changed. */
  readOnly: boolean;
};

// Who is signed in, which institution is open, and what they may do. Two database calls (my_org_list, my_context).
export const getCtx = cache(async (): Promise<Ctx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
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
    isHead: role === "head",
    isCounsellor: role === "head" || roles.includes("counsellor"),
    isVerifier: role === "head" || roles.includes("verifier"),
    isOffice: role !== null,
    setUp: !!c.set_up,
    brand: { name: b.name ?? org.name, colour: b.colour ?? "#1f2937", hasLogo: !!b.has_logo, logoVersion: Number(b.logo_version ?? 0), kind: b.kind ?? null },
    campuses: (c.campuses ?? []) as string[],
    departments: (c.departments ?? []) as string[],
    publicCode: (c.public_code as string | null) ?? null,
    billing, readOnly: !billing.writable,
  };
});

// Any office role: read screens and reports.
export async function requireOffice(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isOffice) redirect("/no-access");
  return ctx;
}
// Head or counsellor: enquiry work.
export async function requireCounsellor(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isCounsellor) redirect("/home");
  return ctx;
}
// Admissions head (or the owner): settings, programmes, sources, team, audit trail, access log.
export async function requireHead(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx.isHead) redirect("/home");
  return ctx;
}
