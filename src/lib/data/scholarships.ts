// Scholarships, the student and parent side (0846). The office runs scholarships in Eternity Finance (Scholarships); here a
// student or parent sees what is open, applies, and follows applications, awards, payments and the government portal status.
// Everything comes from database functions that resolve the student to the Finance books of their campus; a campus
// without linked Finance books is simply not offered scholarships.
import { untyped } from "@/lib/data/schedule";

export type SchemeKind = "merit" | "need" | "sports" | "government" | "sponsor";
export const SCHEME_KIND: Record<SchemeKind, string> = { merit: "Merit", need: "Need based", sports: "Sports", government: "Government", sponsor: "Private sponsor" };
export type AppStatus = "submitted" | "shortlisted" | "approved" | "rejected" | "withdrawn";
export const APP_STATUS: Record<AppStatus, string> = { submitted: "Waiting", shortlisted: "Shortlisted", approved: "Approved", rejected: "Not selected", withdrawn: "Withdrawn" };
export type GovtStatus = "applied" | "verified" | "sanctioned" | "credited" | "rejected";
export const GOVT_STATUS: Record<GovtStatus, string> = { applied: "Applied", verified: "Verified by institute", sanctioned: "Sanctioned", credited: "Credited", rejected: "Rejected" };

export type OpenScheme = {
  id: number; name: string; kind: SchemeKind; fy: string | null; amountKind: "amount" | "percent"; amount: number; seats: number | null; eligibility: string | null;
  docs: string[]; opensOn: string | null; closesOn: string | null; applied: boolean;
};
export type Payment = { amount: number; mode: "fee_credit" | "paid_out"; reference: string | null; paidOn: string | null; createdAt: string; bill: string | null };
export type MyApplication = { id: number; scheme: string; kind: SchemeKind; status: AppStatus; awarded: number | null; reason: string | null; createdAt: string; paid: number; payments: Payment[] };
export type MyGovt = { id: number; portal: string; scheme: string | null; portalAppId: string | null; fy: string | null; status: GovtStatus; sanctioned: number | null; creditedOn: string | null; note: string | null };
export type FamilyView = { offered: boolean; open: OpenScheme[]; mine: MyApplication[]; govt: MyGovt[] };

type J = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const str = (v: unknown) => (v == null ? null : String(v));

/** What a student or parent sees for one child. */
export async function getFamilyScholarships(studentId: number): Promise<FamilyView> {
  const db = await untyped();
  const [o, m] = await Promise.all([db.rpc("scholarship_open", { p_student: studentId }), db.rpc("scholarship_my", { p_student: studentId })]);
  const open = (o.data ?? {}) as J, mine = (m.data ?? {}) as J;
  const offered = open.offered === true || mine.offered === true;
  if (!offered) return { offered: false, open: [], mine: [], govt: [] };
  return {
    offered,
    open: ((open.schemes ?? []) as J[]).map((s) => ({
      id: num(s.id), name: String(s.name), kind: s.kind as SchemeKind, fy: str(s.fy), amountKind: s.amount_kind as "amount" | "percent", amount: num(s.amount), seats: s.seats == null ? null : num(s.seats),
      eligibility: str(s.eligibility), docs: (s.docs_required as string[]) ?? [], opensOn: str(s.opens_on), closesOn: str(s.closes_on), applied: s.applied === true,
    })),
    mine: ((mine.applications ?? []) as J[]).map((a) => ({
      id: num(a.id), scheme: String(a.scheme), kind: a.kind as SchemeKind, status: a.status as AppStatus, awarded: a.awarded == null ? null : num(a.awarded), reason: str(a.reason),
      createdAt: String(a.created_at), paid: num(a.paid),
      payments: ((a.payments ?? []) as J[]).map((p) => ({ amount: num(p.amount), mode: p.mode as Payment["mode"], reference: str(p.reference), paidOn: str(p.paid_on), createdAt: String(p.created_at), bill: str(p.bill) })),
    })),
    govt: ((mine.govt ?? []) as J[]).map((g) => ({
      id: num(g.id), portal: String(g.portal), scheme: str(g.scheme), portalAppId: str(g.portal_app_id), fy: str(g.fy), status: g.status as GovtStatus, sanctioned: g.sanctioned == null ? null : num(g.sanctioned),
      creditedOn: str(g.credited_on), note: str(g.note),
    })),
  };
}
