// Scholarships and sponsorships (0846): reads for the office desk and for a family. Writes are in
// src/app/dashboard/scholarships/actions.ts. The tables are in the fees schema; names of students and classes
// are read separately from public (no cross-schema embed).
import { untyped } from "@/lib/data/schedule";

export type SchemeKind = "merit" | "need" | "sports" | "government" | "sponsor";
export const SCHEME_KIND: Record<SchemeKind, string> = { merit: "Merit", need: "Need based", sports: "Sports", government: "Government", sponsor: "Private sponsor" };
export const SPONSOR_KIND: Record<string, string> = { government: "Government", trust: "Trust", company: "Company", alumni: "Alumni", individual: "Individual", private: "Private" };
export type AppStatus = "submitted" | "shortlisted" | "approved" | "rejected" | "withdrawn";
export const APP_STATUS: Record<AppStatus, string> = { submitted: "Waiting", shortlisted: "Shortlisted", approved: "Approved", rejected: "Not selected", withdrawn: "Withdrawn" };
export type GovtStatus = "applied" | "verified" | "sanctioned" | "credited" | "rejected";
export const GOVT_STATUS: Record<GovtStatus, string> = { applied: "Applied", verified: "Verified by institute", sanctioned: "Sanctioned", credited: "Credited", rejected: "Rejected" };

export type Sponsor = { id: number; name: string; kind: string; contact: string | null; note: string | null; active: boolean; pledged: number; awarded: number; disbursed: number; schemes: number };
export type Scheme = {
  id: number; name: string; kind: SchemeKind; sponsorId: number | null; sponsorName: string | null; yearId: number | null; yearName: string | null;
  amountKind: "amount" | "percent"; amount: number; seats: number | null; fund: number | null; eligibility: string | null; docs: string[];
  opensOn: string | null; closesOn: string | null; status: "draft" | "open" | "closed";
  applicants: number; approved: number; awarded: number; disbursed: number;
};
export type Application = {
  id: number; schemeId: number; schemeName: string; schemeKind: SchemeKind; amountKind: "amount" | "percent"; schemeAmount: number; studentId: number; studentName: string;
  admissionNo: string; classLabel: string; appliedName: string | null; statement: string | null; docsNote: string | null; docsVerified: boolean; docsRequired: string[];
  status: AppStatus; awarded: number | null; reason: string | null; createdAt: string; decidedAt: string | null; disbursed: number;
  /** the student's bills of the scheme's year (for a percent scheme), and open bills a credit can go to */
  feeBase: number; openBills: { id: number; title: string; balance: number }[];
};
export type Payout = { id: number; applicationId: number; schemeId: number; schemeName: string; studentId: number; studentName: string; amount: number; mode: "fee_credit" | "paid_out"; invoiceTitle: string | null; reference: string | null; paidOn: string | null; note: string | null; createdAt: string };
export type GovtRecord = {
  id: number; studentId: number; studentName: string; classLabel: string; yearId: number | null; yearName: string | null; portal: string; schemeName: string | null; portalAppId: string | null;
  status: GovtStatus; sanctioned: number | null; creditedOn: string | null; note: string | null; trail: { status: GovtStatus; on: string; by: string | null; note: string | null }[]; updatedAt: string;
};

const num = (v: unknown) => (v == null ? 0 : Number(v));
type Row = Record<string, unknown>;
const LIMIT = 5000;

async function people(ids: number[]) {
  const db = await untyped();
  const u = [...new Set(ids)];
  if (!u.length) return { name: new Map<number, { name: string; adm: string }>(), cls: new Map<number, string>() };
  const [{ data: st }, { data: en }] = await Promise.all([
    db.from("student").select("id, full_name, admission_no").in("id", u),
    db.from("student_enrollment").select("student_id, section(name, class(name))").in("student_id", u).neq("status", "transferred"),
  ]);
  return {
    name: new Map(((st ?? []) as { id: number; full_name: string; admission_no: string }[]).map((s) => [s.id, { name: s.full_name, adm: s.admission_no }])),
    cls: new Map(((en ?? []) as unknown as { student_id: number; section: { name: string; class: { name: string } | null } | null }[])
      .map((e) => [e.student_id, e.section ? `${e.section.class?.name ?? ""}-${e.section.name}` : ""])),
  };
}

export type Desk = { schemes: Scheme[]; applications: Application[]; payouts: Payout[]; govt: GovtRecord[]; sponsors: Sponsor[]; years: { id: number; name: string; current: boolean }[] };

/** Everything the office, principal and Management see (the database shows each person only what they may). */
export async function getScholarshipDesk(): Promise<Desk> {
  const db = await untyped();
  const f = db.schema("fees");
  const [sc, ap, di, go, sp, yr] = await Promise.all([
    f.from("scholarship_scheme").select("*").order("created_at", { ascending: false }).limit(500),
    f.from("scholarship_application").select("*").order("created_at", { ascending: false }).limit(LIMIT),
    f.from("scholarship_disbursement").select("*").order("created_at", { ascending: false }).limit(LIMIT),
    f.from("scholarship_govt").select("*").order("updated_at", { ascending: false }).limit(2000),
    f.from("scholarship_sponsor").select("*").order("name").limit(500),
    db.from("academic_year").select("id, name, is_current").order("start_date", { ascending: false }).limit(20),
  ]);
  const schemeRows = (sc.data ?? []) as Row[], appRows = (ap.data ?? []) as Row[], disRows = (di.data ?? []) as Row[], govRows = (go.data ?? []) as Row[], spRows = (sp.data ?? []) as Row[];
  const years = ((yr.data ?? []) as { id: number; name: string; is_current: boolean }[]).map((y) => ({ id: y.id, name: y.name, current: y.is_current }));
  const yearName = new Map(years.map((y) => [y.id, y.name]));
  const sponsorName = new Map(spRows.map((s) => [num(s.id), String(s.name)]));
  const ppl = await people([...appRows.map((a) => num(a.student_id)), ...govRows.map((g) => num(g.student_id)), ...disRows.map((d) => num(d.student_id))]);

  // bills: the base of a percent scheme, and open bills a credit can go to (only for people who are waiting or approved)
  const needBills = [...new Set(appRows.filter((a) => a.status === "approved" || a.status === "submitted" || a.status === "shortlisted").map((a) => num(a.student_id)))];
  const { data: inv } = needBills.length
    ? await db.schema("fees").from("fee_invoice").select("id, student_id, academic_year_id, title, amount, paid_amount, status").in("student_id", needBills.slice(0, 1000)).neq("status", "cancelled").limit(LIMIT)
    : { data: [] as Row[] };
  const bills = (inv ?? []) as Row[];
  const invTitle = new Map(bills.map((b) => [num(b.id), String(b.title)]));

  const disByApp = new Map<number, number>(), disByScheme = new Map<number, number>();
  for (const d of disRows) {
    disByApp.set(num(d.application_id), (disByApp.get(num(d.application_id)) ?? 0) + num(d.amount));
    disByScheme.set(num(d.scheme_id), (disByScheme.get(num(d.scheme_id)) ?? 0) + num(d.amount));
  }
  const schemeById = new Map(schemeRows.map((s) => [num(s.id), s]));

  const applications: Application[] = appRows.map((a) => {
    const s = schemeById.get(num(a.scheme_id));
    const sid = num(a.student_id);
    const mine = bills.filter((b) => num(b.student_id) === sid);
    return {
      id: num(a.id), schemeId: num(a.scheme_id), schemeName: String(s?.name ?? "Scheme"), schemeKind: (s?.kind ?? "merit") as SchemeKind,
      amountKind: (s?.amount_kind ?? "amount") as "amount" | "percent", schemeAmount: num(s?.amount), studentId: sid,
      studentName: ppl.name.get(sid)?.name ?? "Student", admissionNo: ppl.name.get(sid)?.adm ?? "", classLabel: ppl.cls.get(sid) ?? "",
      appliedName: (a.applied_name as string) ?? null, statement: (a.statement as string) ?? null, docsNote: (a.docs_note as string) ?? null, docsVerified: !!a.docs_verified,
      docsRequired: (s?.docs_required as string[] | undefined) ?? [], status: a.status as AppStatus, awarded: a.awarded == null ? null : num(a.awarded),
      reason: (a.reason as string) ?? null, createdAt: String(a.created_at), decidedAt: (a.decided_at as string) ?? null, disbursed: disByApp.get(num(a.id)) ?? 0,
      feeBase: mine.filter((b) => num(b.academic_year_id) === num(s?.academic_year_id)).reduce((n, b) => n + num(b.amount), 0),
      openBills: mine.filter((b) => b.status === "due" || b.status === "part").map((b) => ({ id: num(b.id), title: String(b.title), balance: Math.max(0, num(b.amount) - num(b.paid_amount)) })),
    };
  });

  const appsByScheme = new Map<number, Application[]>();
  for (const a of applications) appsByScheme.set(a.schemeId, [...(appsByScheme.get(a.schemeId) ?? []), a]);
  const schemes: Scheme[] = schemeRows.map((s) => {
    const list = (appsByScheme.get(num(s.id)) ?? []).filter((a) => a.status !== "withdrawn");
    const ok = list.filter((a) => a.status === "approved");
    return {
      id: num(s.id), name: String(s.name), kind: s.kind as SchemeKind, sponsorId: s.sponsor_id == null ? null : num(s.sponsor_id), sponsorName: s.sponsor_id == null ? null : sponsorName.get(num(s.sponsor_id)) ?? null,
      yearId: s.academic_year_id == null ? null : num(s.academic_year_id), yearName: s.academic_year_id == null ? null : yearName.get(num(s.academic_year_id)) ?? null,
      amountKind: s.amount_kind as "amount" | "percent", amount: num(s.amount), seats: s.seats == null ? null : num(s.seats), fund: s.fund_total == null ? null : num(s.fund_total),
      eligibility: (s.eligibility as string) ?? null, docs: (s.docs_required as string[]) ?? [], opensOn: (s.opens_on as string) ?? null, closesOn: (s.closes_on as string) ?? null,
      status: s.status as Scheme["status"], applicants: list.length, approved: ok.length, awarded: ok.reduce((n, a) => n + (a.awarded ?? 0), 0), disbursed: disByScheme.get(num(s.id)) ?? 0,
    };
  });

  const sponsors: Sponsor[] = spRows.map((s) => {
    const mine = schemes.filter((x) => x.sponsorId === num(s.id));
    return {
      id: num(s.id), name: String(s.name), kind: String(s.kind), contact: (s.contact as string) ?? null, note: (s.note as string) ?? null, active: !!s.active,
      pledged: mine.reduce((n, x) => n + (x.fund ?? 0), 0), awarded: mine.reduce((n, x) => n + x.awarded, 0), disbursed: mine.reduce((n, x) => n + x.disbursed, 0), schemes: mine.length,
    };
  });

  const payouts: Payout[] = disRows.map((d) => ({
    id: num(d.id), applicationId: num(d.application_id), schemeId: num(d.scheme_id), schemeName: String(schemeById.get(num(d.scheme_id))?.name ?? "Scheme"),
    studentId: num(d.student_id), studentName: ppl.name.get(num(d.student_id))?.name ?? "Student", amount: num(d.amount), mode: d.mode as Payout["mode"],
    invoiceTitle: d.invoice_id == null ? null : invTitle.get(num(d.invoice_id)) ?? "Fee bill", reference: (d.reference as string) ?? null, paidOn: (d.paid_on as string) ?? null,
    note: (d.note as string) ?? null, createdAt: String(d.created_at),
  }));

  const govt: GovtRecord[] = govRows.map((g) => ({
    id: num(g.id), studentId: num(g.student_id), studentName: ppl.name.get(num(g.student_id))?.name ?? "Student", classLabel: ppl.cls.get(num(g.student_id)) ?? "",
    yearId: g.academic_year_id == null ? null : num(g.academic_year_id), yearName: g.academic_year_id == null ? null : yearName.get(num(g.academic_year_id)) ?? null,
    portal: String(g.portal), schemeName: (g.scheme_name as string) ?? null, portalAppId: (g.portal_app_id as string) ?? null, status: g.status as GovtStatus,
    sanctioned: g.sanctioned == null ? null : num(g.sanctioned), creditedOn: (g.credited_on as string) ?? null, note: (g.note as string) ?? null,
    trail: (g.trail as GovtRecord["trail"]) ?? [], updatedAt: String(g.updated_at),
  }));
  return { schemes, applications, payouts, govt, sponsors, years };
}

export type FamilyView = {
  open: Scheme[]; mine: Application[]; payouts: Payout[]; govt: GovtRecord[];
};

/** What a student or parent sees for one child: schemes open now, the child's applications, awards and portal records. */
export async function getFamilyScholarships(studentId: number): Promise<FamilyView> {
  const db = await untyped();
  const f = db.schema("fees");
  const [sc, ap, di, go] = await Promise.all([
    f.from("scholarship_scheme").select("*").eq("status", "open").order("closes_on", { ascending: true, nullsFirst: false }).limit(100),
    f.from("scholarship_application").select("*").eq("student_id", studentId).order("created_at", { ascending: false }).limit(100),
    f.from("scholarship_disbursement").select("*").eq("student_id", studentId).order("created_at", { ascending: false }).limit(200),
    f.from("scholarship_govt").select("*").eq("student_id", studentId).order("updated_at", { ascending: false }).limit(50),
  ]);
  const schemeRows = (sc.data ?? []) as Row[], appRows = (ap.data ?? []) as Row[], disRows = (di.data ?? []) as Row[], govRows = (go.data ?? []) as Row[];
  // schemes of earlier applications that are closed now
  const missing = [...new Set(appRows.map((a) => num(a.scheme_id)))].filter((id) => !schemeRows.some((s) => num(s.id) === id));
  const extra = missing.length ? ((await f.from("scholarship_scheme").select("*").in("id", missing)).data ?? []) as Row[] : [];
  const all = [...schemeRows, ...extra];
  const byId = new Map(all.map((s) => [num(s.id), s]));
  const { data: yr } = await db.from("academic_year").select("id, name").limit(30);
  const yearName = new Map(((yr ?? []) as { id: number; name: string }[]).map((y) => [y.id, y.name]));
  const { data: inv } = disRows.some((d) => d.invoice_id != null) ? await f.from("fee_invoice").select("id, title").in("id", disRows.filter((d) => d.invoice_id != null).map((d) => num(d.invoice_id))) : { data: [] };
  const invTitle = new Map(((inv ?? []) as { id: number; title: string }[]).map((i) => [i.id, i.title]));
  const toScheme = (s: Row): Scheme => ({
    id: num(s.id), name: String(s.name), kind: s.kind as SchemeKind, sponsorId: null, sponsorName: null, yearId: s.academic_year_id == null ? null : num(s.academic_year_id),
    yearName: s.academic_year_id == null ? null : yearName.get(num(s.academic_year_id)) ?? null, amountKind: s.amount_kind as "amount" | "percent", amount: num(s.amount),
    seats: s.seats == null ? null : num(s.seats), fund: null, eligibility: (s.eligibility as string) ?? null, docs: (s.docs_required as string[]) ?? [], opensOn: (s.opens_on as string) ?? null,
    closesOn: (s.closes_on as string) ?? null, status: s.status as Scheme["status"], applicants: 0, approved: 0, awarded: 0, disbursed: 0,
  });
  const ppl = await people([studentId]);
  const mine: Application[] = appRows.map((a) => {
    const s = byId.get(num(a.scheme_id));
    return {
      id: num(a.id), schemeId: num(a.scheme_id), schemeName: String(s?.name ?? "Scheme"), schemeKind: (s?.kind ?? "merit") as SchemeKind, amountKind: (s?.amount_kind ?? "amount") as "amount" | "percent",
      schemeAmount: num(s?.amount), studentId, studentName: ppl.name.get(studentId)?.name ?? "", admissionNo: ppl.name.get(studentId)?.adm ?? "", classLabel: ppl.cls.get(studentId) ?? "",
      appliedName: (a.applied_name as string) ?? null, statement: (a.statement as string) ?? null, docsNote: (a.docs_note as string) ?? null, docsVerified: !!a.docs_verified,
      docsRequired: (s?.docs_required as string[] | undefined) ?? [], status: a.status as AppStatus, awarded: a.awarded == null ? null : num(a.awarded), reason: (a.reason as string) ?? null,
      createdAt: String(a.created_at), decidedAt: (a.decided_at as string) ?? null,
      disbursed: disRows.filter((d) => num(d.application_id) === num(a.id)).reduce((n, d) => n + num(d.amount), 0), feeBase: 0, openBills: [],
    };
  });
  const payouts: Payout[] = disRows.map((d) => ({
    id: num(d.id), applicationId: num(d.application_id), schemeId: num(d.scheme_id), schemeName: String(byId.get(num(d.scheme_id))?.name ?? "Scheme"), studentId,
    studentName: ppl.name.get(studentId)?.name ?? "", amount: num(d.amount), mode: d.mode as Payout["mode"], invoiceTitle: d.invoice_id == null ? null : invTitle.get(num(d.invoice_id)) ?? "Fee bill",
    reference: (d.reference as string) ?? null, paidOn: (d.paid_on as string) ?? null, note: (d.note as string) ?? null, createdAt: String(d.created_at),
  }));
  const govt: GovtRecord[] = govRows.map((g) => ({
    id: num(g.id), studentId, studentName: ppl.name.get(studentId)?.name ?? "", classLabel: ppl.cls.get(studentId) ?? "", yearId: g.academic_year_id == null ? null : num(g.academic_year_id),
    yearName: g.academic_year_id == null ? null : yearName.get(num(g.academic_year_id)) ?? null, portal: String(g.portal), schemeName: (g.scheme_name as string) ?? null,
    portalAppId: (g.portal_app_id as string) ?? null, status: g.status as GovtStatus, sanctioned: g.sanctioned == null ? null : num(g.sanctioned), creditedOn: (g.credited_on as string) ?? null,
    note: (g.note as string) ?? null, trail: (g.trail as GovtRecord["trail"]) ?? [], updatedAt: String(g.updated_at),
  }));
  return { open: schemeRows.map(toScheme), mine, payouts, govt };
}
