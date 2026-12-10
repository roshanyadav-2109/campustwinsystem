// Scholarships: the labels and shapes shared by the server data file (lib/data/scholarships.ts) and the family screen, which is a
// client component and so must not import server code.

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
// 0983: renewal at risk ("Attendance 68%: your Merit renewal needs 75%") and government portal windows (NSP / state)
export type Warning = { scheme: string; kind: "attendance" | "backlog" | "cgpa"; message: string };
export type PortalOpen = {
  id: number; portal: string; schemeName: string; fy: string | null; applyBy: string; daysLeft: number; link: string | null; note: string | null;
  reported: { id: number; portalAppId: string | null; status: GovtStatus } | null;
};
export type AtRisk = { studentId: number; name: string; admissionNo: string | null; className: string | null; warnings: Warning[] };
export type FamilyView = { offered: boolean; open: OpenScheme[]; mine: MyApplication[]; govt: MyGovt[]; warnings: Warning[]; portals: PortalOpen[] };
