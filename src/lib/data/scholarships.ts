// Scholarships, the student and parent side (0846). The office runs scholarships in Eternity Finance (Scholarships); here a
// student or parent sees what is open, applies, and follows applications, awards, payments and the government portal status.
// Everything comes from database functions that resolve the student to the Finance books of their campus; a campus
// without linked Finance books is simply not offered scholarships.
import { untyped } from "@/lib/data/schedule";
import type { AppStatus, AtRisk, FamilyView, GovtStatus, Payment, PortalOpen, SchemeKind, Warning } from "@/lib/scholarships-shared";
export * from "@/lib/scholarships-shared";

type J = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const str = (v: unknown) => (v == null ? null : String(v));

/** What a student or parent sees for one child. */
export async function getFamilyScholarships(studentId: number): Promise<FamilyView> {
  const db = await untyped();
  const [o, m, w, p] = await Promise.all([db.rpc("scholarship_open", { p_student: studentId }), db.rpc("scholarship_my", { p_student: studentId }),
    db.rpc("scholarship_warnings", { p_student: studentId }), db.rpc("scholarship_portals", { p_student: studentId })]);
  const open = (o.data ?? {}) as J, mine = (m.data ?? {}) as J;
  const offered = open.offered === true || mine.offered === true;
  if (!offered) return { offered: false, open: [], mine: [], govt: [], warnings: [], portals: [] };
  return {
    offered,
    warnings: ((w.data ?? []) as J[]).map((x) => ({ scheme: String(x.scheme), kind: x.kind as Warning["kind"], message: String(x.message) })),
    portals: ((p.data ?? []) as J[]).map((x): PortalOpen => {
      const r = x.reported as J | null;
      return {
        id: num(x.id), portal: String(x.portal), schemeName: String(x.scheme_name), fy: str(x.fy), applyBy: String(x.apply_by), daysLeft: num(x.days_left), link: str(x.link), note: str(x.note),
        reported: r ? { id: num(r.id), portalAppId: str(r.portal_app_id), status: r.status as GovtStatus } : null,
      };
    }),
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

/** Mentors, class teachers, HoDs and the head: students whose scholarship renewal is at risk (0983). */
export async function getScholarshipsAtRisk(): Promise<AtRisk[] | null> {
  const db = await untyped();
  const { data, error } = await db.rpc("scholarship_at_risk");
  if (error) return null;
  return ((data ?? []) as J[]).map((x) => ({
    studentId: num(x.student_id), name: String(x.name), admissionNo: str(x.admission_no), className: str(x.class),
    warnings: ((x.warnings ?? []) as J[]).map((w) => ({ scheme: String(w.scheme), kind: w.kind as Warning["kind"], message: String(w.message) })),
  }));
}
