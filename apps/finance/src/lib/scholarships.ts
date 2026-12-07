import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getCtx, type Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { FeeCaps } from "@/lib/fees";

// Scholarships (migration 0846). Works with or without accounting: nothing here uses requireBooks(), so a Finance Basic
// organisation (fees and scholarships, no books) opens these screens too. The database decides who may do what.
export type ScholarCtx = Ctx & { caps: FeeCaps; booksOn: boolean; isHeadOrOwner: boolean };

const base = cache(async (): Promise<ScholarCtx> => {
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const [{ data: caps }, { data: books }] = await Promise.all([
    l.rpc("fee_caps", { p_org: ctx.org.id }),
    l.rpc("scholarship_books_on", { p_org: ctx.org.id }),
  ]);
  return { ...ctx, caps: (caps ?? {}) as FeeCaps, booksOn: books === true, isHeadOrOwner: ctx.hasAny(["finance_head", "owner"]) };
});
export async function scholarCtx(need: keyof FeeCaps = "all"): Promise<ScholarCtx> {
  const c = await base();
  if (!c.caps[need]) redirect("/home");
  return c;
}

export const SCHEME_KIND: Record<string, string> = { merit: "Merit", need: "Need based", sports: "Sports", government: "Government", sponsor: "Private sponsor" };
export const SPONSOR_KIND: Record<string, string> = { government: "Government", trust: "Trust", company: "Company", alumni: "Alumni", individual: "Individual", private: "Private" };
export const APP_STATUS: Record<string, string> = { submitted: "Waiting", shortlisted: "Shortlisted", approved: "Approved", rejected: "Not selected", withdrawn: "Withdrawn" };
export const GOVT_STATUS: Record<string, string> = { applied: "Applied", verified: "Verified by institute", sanctioned: "Sanctioned", credited: "Credited", rejected: "Rejected" };
export const SCHEME_STATUS: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v == null ? null : String(v));

export type Sponsor = { id: number; name: string; kind: string; contact: string | null; note: string | null; active: boolean; partyId: number | null; pledged: number; awarded: number; paid: number; schemes: number };
export type Scheme = {
  id: number; name: string; kind: string; sponsorId: number | null; sponsorName: string | null; fy: string | null; amountKind: "amount" | "percent"; amount: number;
  seats: number | null; fund: number | null; eligibility: string | null; docs: string[]; opensOn: string | null; closesOn: string | null; status: string;
  applicants: number; approved: number; awarded: number; paid: number;
};
export type Application = {
  id: number; schemeId: number; schemeName: string; schemeAmountKind: string; schemeAmount: number; payerId: number | null; campusStudentId: number | null; name: string; admissionNo: string | null;
  classKey: string | null; byFamily: boolean; statement: string | null; docsNote: string | null; docsRequired: string[]; docsVerified: boolean; status: string; awarded: number | null;
  reason: string | null; createdAt: string; decidedAt: string | null; paid: number;
};
export type Payout = { id: number; applicationId: number; schemeName: string; applicant: string; admissionNo: string | null; amount: number; mode: string; reference: string | null; paidOn: string | null; note: string | null; booked: boolean; createdAt: string; sponsorStatus: string | null; claimRef: string | null };
export type Govt = {
  id: number; payerId: number | null; campusStudentId: number | null; name: string; admissionNo: string | null; fy: string | null; portal: string; schemeName: string | null; portalAppId: string | null;
  status: string; sanctioned: number | null; creditedOn: string | null; note: string | null; trail: { status: string; on: string; by: string | null; note: string | null }[]; updatedAt: string;
};
export type Desk = { schemes: Scheme[]; sponsors: Sponsor[]; applications: Application[]; payouts: Payout[]; govt: Govt[] };

const LIMIT = 5000;
export async function loadDesk(ctx: ScholarCtx): Promise<Desk> {
  const l = loose(ctx.db);
  const org = ctx.org.id;
  const [sc, sp, ap, di, go] = await Promise.all([
    l.from("scholarship_scheme").select("*").eq("org_id", org).order("created_at", { ascending: false }).limit(500),
    l.from("scholarship_sponsor").select("*").eq("org_id", org).order("name").limit(500),
    l.from("scholarship_application").select("*").eq("org_id", org).order("created_at", { ascending: false }).limit(LIMIT),
    l.from("scholarship_disbursement").select("*").eq("org_id", org).order("created_at", { ascending: false }).limit(LIMIT),
    l.from("scholarship_govt").select("*").eq("org_id", org).order("updated_at", { ascending: false }).limit(LIMIT),
  ]);
  const schemeRows = (sc.data ?? []) as Row[], sponsorRows = (sp.data ?? []) as Row[], appRows = (ap.data ?? []) as Row[], disRows = (di.data ?? []) as Row[], govRows = (go.data ?? []) as Row[];
  const sponsorName = new Map(sponsorRows.map((x) => [n(x.id), String(x.name)]));
  const schemeById = new Map(schemeRows.map((x) => [n(x.id), x]));
  const paidByApp = new Map<number, number>(), paidByScheme = new Map<number, number>();
  for (const d of disRows) {
    if (d.mode === "sponsor" && d.sponsor_status === "rejected") continue;   // 0863: a rejected sponsor share no longer counts against the award
    paidByApp.set(n(d.application_id), (paidByApp.get(n(d.application_id)) ?? 0) + n(d.amount));
    paidByScheme.set(n(d.scheme_id), (paidByScheme.get(n(d.scheme_id)) ?? 0) + n(d.amount));
  }
  const applications: Application[] = appRows.map((a) => {
    const sch = schemeById.get(n(a.scheme_id));
    return {
      id: n(a.id), schemeId: n(a.scheme_id), schemeName: String(sch?.name ?? "Scheme"), schemeAmountKind: String(sch?.amount_kind ?? "amount"), schemeAmount: n(sch?.amount),
      payerId: a.payer_id == null ? null : n(a.payer_id), campusStudentId: a.campus_student_id == null ? null : n(a.campus_student_id), name: String(a.applicant_name), admissionNo: s(a.admission_no),
      classKey: s(a.class_key), byFamily: !!a.by_family, statement: s(a.statement), docsNote: s(a.docs_note), docsRequired: (sch?.docs_required as string[] | undefined) ?? [], docsVerified: !!a.docs_verified,
      status: String(a.status), awarded: a.awarded == null ? null : n(a.awarded), reason: s(a.reason), createdAt: String(a.created_at), decidedAt: s(a.decided_at), paid: paidByApp.get(n(a.id)) ?? 0,
    };
  });
  const byScheme = new Map<number, Application[]>();
  for (const a of applications) byScheme.set(a.schemeId, [...(byScheme.get(a.schemeId) ?? []), a]);
  const schemes: Scheme[] = schemeRows.map((x) => {
    const list = (byScheme.get(n(x.id)) ?? []).filter((a) => a.status !== "withdrawn");
    const ok = list.filter((a) => a.status === "approved");
    return {
      id: n(x.id), name: String(x.name), kind: String(x.kind), sponsorId: x.sponsor_id == null ? null : n(x.sponsor_id), sponsorName: x.sponsor_id == null ? null : sponsorName.get(n(x.sponsor_id)) ?? null,
      fy: s(x.fy), amountKind: x.amount_kind as "amount" | "percent", amount: n(x.amount), seats: x.seats == null ? null : n(x.seats), fund: x.fund_total == null ? null : n(x.fund_total),
      eligibility: s(x.eligibility), docs: (x.docs_required as string[]) ?? [], opensOn: s(x.opens_on), closesOn: s(x.closes_on), status: String(x.status),
      applicants: list.length, approved: ok.length, awarded: ok.reduce((t, a) => t + (a.awarded ?? 0), 0), paid: paidByScheme.get(n(x.id)) ?? 0,
    };
  });
  const sponsors: Sponsor[] = sponsorRows.map((x) => {
    const mine = schemes.filter((y) => y.sponsorId === n(x.id));
    return {
      id: n(x.id), name: String(x.name), kind: String(x.kind), contact: s(x.contact), note: s(x.note), active: !!x.active, partyId: x.party_id == null ? null : n(x.party_id),
      pledged: mine.reduce((t, y) => t + (y.fund ?? 0), 0), awarded: mine.reduce((t, y) => t + y.awarded, 0), paid: mine.reduce((t, y) => t + y.paid, 0), schemes: mine.length,
    };
  });
  const appById = new Map(applications.map((a) => [a.id, a]));
  const payouts: Payout[] = disRows.map((d) => ({
    id: n(d.id), applicationId: n(d.application_id), schemeName: String(schemeById.get(n(d.scheme_id))?.name ?? "Scheme"), applicant: appById.get(n(d.application_id))?.name ?? "Student",
    admissionNo: appById.get(n(d.application_id))?.admissionNo ?? null, amount: n(d.amount), mode: String(d.mode), reference: s(d.reference), paidOn: s(d.paid_on), note: s(d.note),
    booked: d.voucher_id != null, createdAt: String(d.created_at), sponsorStatus: s(d.sponsor_status), claimRef: s(d.claim_ref),
  }));
  const govt: Govt[] = govRows.map((g) => ({
    id: n(g.id), payerId: g.payer_id == null ? null : n(g.payer_id), campusStudentId: g.campus_student_id == null ? null : n(g.campus_student_id), name: String(g.applicant_name), admissionNo: s(g.admission_no),
    fy: s(g.fy), portal: String(g.portal), schemeName: s(g.scheme_name), portalAppId: s(g.portal_app_id), status: String(g.status), sanctioned: g.sanctioned == null ? null : n(g.sanctioned),
    creditedOn: s(g.credited_on), note: s(g.note), trail: (g.trail as Govt["trail"]) ?? [], updatedAt: String(g.updated_at),
  }));
  return { schemes, sponsors, applications, payouts, govt };
}
