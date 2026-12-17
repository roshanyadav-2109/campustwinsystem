import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { logAccess } from "@/lib/access";
import { APP_STATUS, CATEGORIES, type Question } from "@/lib/portal";
import { phoneText, when } from "@/lib/leads";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { reviewApplication } from "../actions";
import type { DocsView, FeesView } from "@/lib/docs";
import { OfficeDocuments, OfficeFees } from "../documents-fees";
import { OfficeSelection } from "../selection";
import { OfficeOffer } from "../offer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Application" };

type App = Record<string, unknown> & { id: number; app_no: string; status: string; full_name: string | null; lead_id: number | null; form_id: number; applicant_id: number; form_version: number | null;
  answers: Record<string, string>; review_note: string | null; reviewed_at: string | null; submitted_at: string | null };
const CAT = Object.fromEntries(CATEGORIES);

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("application").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const a = data as App | null;
  if (!a) notFound();
  const [{ data: form }, { data: who }, programmes, { data: docs }, { data: fees }, { data: ver }, { data: hid }] = await Promise.all([
    db.from("form").select("name, fields, documents").eq("id", a.form_id).maybeSingle(),
    db.from("applicant").select("email").eq("id", a.applicant_id).maybeSingle(),
    programmesOf(ctx),
    a.status === "draft" ? Promise.resolve({ data: null }) : db.rpc("app_docs", { p_org: ctx.org.id, p_app: a.id }),
    a.status === "draft" ? Promise.resolve({ data: null }) : db.rpc("app_fees", { p_org: ctx.org.id, p_app: a.id }),
    db.from("form_version").select("version").eq("form_id", a.form_id).order("version", { ascending: false }).limit(1).maybeSingle(),
    db.rpc("app_hidden_keys", { p_org: ctx.org.id, p_app: a.id }),
  ]);
  const hidden = new Set((hid ?? []) as string[]);
  const latest = Number((ver as { version?: number } | null)?.version ?? 0);
  const sentOn = a.form_version == null ? null : Number(a.form_version);
  await logAccess(ctx, "view", `application:${a.id}`, a.app_no);
  const f = (form ?? { name: "", fields: [], documents: [] }) as { name: string; fields: Question[]; documents: { kind: string; label: string; required?: boolean }[] };
  const prog = (pid: unknown) => programmes.find((p) => p.id === Number(pid))?.name ?? "";
  const row = (label: string, value: React.ReactNode) => (value === "" || value == null ? null : <div className="grid grid-cols-[180px_minmax(0,1fr)] gap-3 py-1.5"><dt className="text-[13px] text-cx-muted">{label}</dt><dd className="text-[13.5px] text-cx-text">{value}</dd></div>);
  const canReview = ctx.isVerifier && ["submitted", "under_review", "verified", "returned"].includes(a.status);
  return (
    <div>
      <PageHeader title={a.full_name ?? "Application"} sub={`${a.app_no} · ${f.name} · ${APP_STATUS[a.status] ?? a.status}`}>
        <Link href="/applications" className={btnGhost}>All applications</Link>
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Section title="Applicant">
            <dl>
              {row("Email", String(who?.email ?? ""))}
              {row("Mobile", phoneText(String(a.phone ?? "")))}
              {row("Date of birth", fmtDate(String(a.dob ?? "")))}
              {row("Gender", String(a.gender ?? ""))}
              {row("Category", CAT[String(a.category)] ?? "")}
              {row("Person with disability", a.pwd ? "Yes" : "No")}
              {row("Domicile", String(a.domicile_state ?? ""))}
              {row("Address", String(a.address ?? ""))}
              {row("Parent", [a.parent_name, a.parent_phone ? phoneText(String(a.parent_phone)) : null].filter(Boolean).join(", "))}
            </dl>
          </Section>
          <Section title="Programme and education">
            <dl>
              {row("First choice", prog(a.programme1_id))}
              {row("Second choice", prog(a.programme2_id))}
              {row("Third choice", prog(a.programme3_id))}
              {row("Last exam", [a.last_exam, a.last_exam_board].filter(Boolean).join(", "))}
              {row("Marks", a.result_awaited ? "Result awaited" : a.last_exam_pct != null ? `${a.last_exam_pct}%` : "")}
              {row("Entrance exam", [a.entrance_exam, a.entrance_score].filter(Boolean).join(": "))}
              {row("Hostel", a.wants_hostel ? "May need a room" : "")}
              {row("Transport", a.wants_transport ? "May need transport" : "")}
            </dl>
          </Section>
          {f.fields.length > 0 && (
            <Section title="Answers">
              <dl>{f.fields.filter((q) => q.type !== "section" && !hidden.has(q.key)).map((q) => <div key={q.key}>{row(q.label, a.answers?.[q.key] ?? "Not answered")}</div>)}</dl>
            </Section>
          )}
          <OfficeDocuments application={a.id} docs={docs as DocsView | null} canCheck={ctx.isVerifier && a.status !== "draft"} />
          <OfficeFees application={a.id} fees={fees as FeesView | null} canRecord={ctx.isVerifier && !["withdrawn", "rejected"].includes(a.status)} isHead={ctx.isHead} />
          {a.status !== "draft" && <OfficeOffer ctx={ctx} application={a.id} status={a.status} programmes={[a.programme1_id, a.programme2_id, a.programme3_id].map(Number).filter((n, i, l) => n > 0 && l.indexOf(n) === i).map((n) => ({ id: n, name: prog(n) }))} checklist={(docs as DocsView | null)?.checklist ?? []} payments={(fees as FeesView | null)?.payments ?? []} />}
          {a.status !== "draft" && <OfficeSelection ctx={ctx} application={a.id} programmeIds={[a.programme1_id, a.programme2_id, a.programme3_id].map(Number).filter((n) => n > 0)} canBook={(ctx.isCounsellor || ctx.isVerifier) && ["submitted", "under_review", "verified"].includes(a.status)} />}
        </div>
        <div className="space-y-4">
          <Section title="Status">
            <p className="text-[13.5px] text-cx-text">{APP_STATUS[a.status] ?? a.status}</p>
            <p className="text-[12.5px] text-cx-muted">Sent {when(a.submitted_at)}{a.reviewed_at ? ` · last checked ${when(a.reviewed_at)}` : ""}</p>
            {sentOn != null && <p className="mt-1 text-[12.5px] text-cx-muted">Sent on form version {sentOn}{latest > sentOn ? " (the form has changed since)" : ""}</p>}
            {docs && <p className="mt-1 text-[12.5px] text-cx-muted">{(docs as DocsView).docs_ok ? "All needed documents approved" : "Documents not complete"}</p>}
            {a.review_note && <p className="mt-2 text-[13px] text-cx-text-2">Note: {a.review_note}</p>}
            {a.lead_id && <p className="mt-2 text-[13px]"><Link href={`/leads/${a.lead_id}`} className={linkCls}>Open the enquiry and its timeline</Link></p>}
          </Section>
          {canReview && (
            <Section title="Check">
              <ActionForm action={reviewApplication} className="space-y-3">
                <input type="hidden" name="application" value={a.id} />
                <select name="status" aria-label="New status" defaultValue={a.status === "submitted" ? "under_review" : "verified"} className={inputCls}>
                  <option value="under_review">Being checked</option>
                  <option value="verified">Checked: details are right</option>
                  <option value="returned">Return to the applicant for changes</option>
                  {ctx.isHead && <option value="rejected">Not accepted</option>}
                </select>
                <div><label htmlFor="note" className={labelCls}>Note to the applicant (needed to return or not accept)</label>
                  <textarea id="note" name="note" rows={3} maxLength={1000} data-req-if="status=returned|rejected" className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Saving">Save</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
