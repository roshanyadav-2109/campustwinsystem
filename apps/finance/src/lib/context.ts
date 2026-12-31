import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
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
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  org: Org;
  orgs: Org[];
  role: Role;
  canWrite: boolean;
  isAdmin: boolean;
  setUp: boolean;
  /** Accounting books are on for this organisation (false on Finance Basic, and before the books are started). */
  books: boolean;
  /** The plan includes accounting books. */
  booksPlan: boolean;
  /** The fee screens may be used (books organisations: same as setUp). */
  feesReady: boolean;
  /** Finance Basic: free with CampusTwin, fees without books. */
  basic: boolean;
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
  /** The institution's IT coordinator (0970/0973): settings and fixes, never data. */
  it: boolean;
  /** The IT coordinator with no Finance role here: only the IT pages open. */
  itOnly: boolean;
};
export type BillingState = { status: string | null; writable: boolean; planName: string | null; trialDaysLeft: number | null; platformOwner: boolean };

// Who is signed in, which organisation's books are open, and what they may do. Also answers for the IT coordinator who
// holds no Finance role (itOnly): only getItCtx hands that out; getCtx sends them to the IT pages.
const loadCtx = cache(async (): Promise<Ctx> => {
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
  const closed = await closedPages(org.id);
  await stopIfClosed(closed);
  return {
    closed,
    db, userId, email: (claims?.claims?.email as string | undefined) ?? null, org, orgs,
    role: r, canWrite: (r === "admin" || r === "accountant") && billing.writable, isAdmin: r === "admin", setUp: !!c.set_up,
    // A missing key means the old behaviour (before the Basic migration).
    books: c.books === undefined || c.books === null ? true : !!c.books,
    booksPlan: c.books_plan === undefined || c.books_plan === null ? true : !!c.books_plan,
    feesReady: c.fees_ready === undefined || c.fees_ready === null ? !!c.set_up : !!c.fees_ready,
    basic: !!c.basic,
    roles, hasAny: (list2) => list2.some((x) => roles.includes(x)),
    isOwner: roles.includes("owner"), isHead: roles.includes("finance_head"), isApprover: roles.includes("approver"),
    isAuditor: roles.includes("auditor"), isCashier: roles.includes("cashier"),
    billing, readOnly: !billing.writable,
    it: !!c.it, itOnly: !!c.it && roles.length === 0 && !billing.platformOwner,
  };
});

// Every Finance page and action: a person with no Finance role (the IT coordinator alone) is sent to the IT pages.
export async function getCtx(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (ctx.itOnly) redirect("/it");
  return ctx;
}

// The IT pages (and the frame around every page): the IT coordinator too, with no role.
export async function getItCtx(): Promise<Ctx> {
  return loadCtx();
}

// The IT coordinator's pages: the coordinator only (the main admin and owner reach Issues and Tickets through their own checks).
export async function requireIt(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (!ctx.it) redirect("/home");
  return ctx;
}

// Settings the IT coordinator shares with the owner and the Finance Head (roles, developer, campus links).
export async function requireItOrHead(): Promise<Ctx> {
  const ctx = await loadCtx();
  if (!ctx.it && !ctx.isOwner && !ctx.isHead) redirect(ctx.itOnly ? "/it" : "/home");
  return ctx;
}

// "books": pages that need the accounting books (Basic organisations are sent to the upgrade page, others to set up).
// "fees": pages that only need the fee screens (Basic organisations have no books).
export async function requireFeature(feature: "books" | "fees"): Promise<Ctx> {
  const ctx = await getCtx();
  if (feature === "books") {
    if (!ctx.books) redirect("/upgrade");
    if (!ctx.setUp) redirect("/setup");
  } else if (!ctx.feesReady) {
    redirect(ctx.books ? "/setup" : "/home");
  }
  return ctx;
}

export async function requireBooks(): Promise<Ctx> {
  return requireFeature("books");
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
