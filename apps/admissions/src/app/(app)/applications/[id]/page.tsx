import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { logAccess } from "@/lib/access";
import { CATEGORIES, type Question } from "@/lib/portal";
import { phoneText, when } from "@/lib/leads";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Facts, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionMark, Dial, Letter } from "@/components/dash/marks";
import { PhoneTools } from "@/components/phone-tools";
import { ActionForm, Submit } from "@/components/action-form";
import { reviewApplication } from "../actions";
import type { DocsView, FeesView } from "@/lib/docs";
import { OfficeDocuments, OfficeFees } from "../documents-fees";
import { OfficeSelection } from "../selection";
import { OfficeOffer } from "../offer";
import { AppChip } from "../state";
import { onPhone } from "@/phone/on-phone";
import { PhoneApplication } from "@/phone/applications/application";

export const dynamic = "force-dynamic";
export const metadata = { title: "Application" };

type App = Record<string, unknown> & { id: number; app_no: string; status: string; full_name: string | null; lead_id: number | null; form_id: number; applicant_id: number; form_version: number | null;
  answers: Record<string, string>; review_note: string | null; reviewed_at: string | null; submitted_at: string | null };
const CAT = Object.fromEntries(CATEGORIES);
const filled = (rows: [string, React.ReactNode][]) => rows.filter(([, v]) => v !== "" && v != null);
/** label above value, for facts that read better side by side */
const Grid = ({ rows }: { rows: [string, React.ReactNode][] }) => (
  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
    {rows.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[12.5px] text-cx-muted">{k}</dt><dd className="break-words text-[13.5px] font-medium text-cx-text">{v}</dd></div>)}
  </dl>
);

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("application").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const a = data as App | null;
  if (!a) notFound();
  const [{ data: form }, { data: who }, programmes, { data: docs }, { data: fees }, { data: ver }, { data: hid }, { data: offs }] = await Promise.all([
    db.from("form").select("name, fields, documents").eq("id", a.form_id).maybeSingle(),
    db.from("applicant").select("email").eq("id", a.applicant_id).maybeSingle(),
    programmesOf(ctx),
    a.status === "draft" ? Promise.resolve({ data: null }) : db.rpc("app_docs", { p_org: ctx.org.id, p_app: a.id }),
    a.status === "draft" ? Promise.resolve({ data: null }) : db.rpc("app_fees", { p_org: ctx.org.id, p_app: a.id }),
    db.from("form_version").select("version").eq("form_id", a.form_id).order("version", { ascending: false }).limit(1).maybeSingle(),
    db.rpc("app_hidden_keys", { p_org: ctx.org.id, p_app: a.id }),
    db.from("offer").select("status, created_at, accepted_at, decided_at").eq("application_id", a.id).order("created_at", { ascending: false }),
  ]);
  const hidden = new Set((hid ?? []) as string[]);
  const latest = Number((ver as { version?: number } | null)?.version ?? 0);
  const sentOn = a.form_version == null ? null : Number(a.form_version);
  await logAccess(ctx, "view", `application:${a.id}`, a.app_no);
  const f = (form ?? { name: "", fields: [], documents: [] }) as { name: string; fields: Question[]; documents: { kind: string; label: string; required?: boolean }[] };
  const prog = (pid: unknown) => programmes.find((p) => p.id === Number(pid))?.name ?? "";
  const canReview = ctx.isVerifier && ["submitted", "under_review", "verified", "returned"].includes(a.status);
  const name = a.full_name ?? "Unnamed";
  const mobile = String(a.phone ?? ""), intl = mobile.length === 10 ? "91" + mobile : mobile;
  const pct = a.result_awaited || a.last_exam_pct == null ? null : Number(a.last_exam_pct);
  // the road of an application, and where it stands now
  const docsOk = !!(docs as DocsView | null)?.docs_ok;
  const feeState = (fees as FeesView | null)?.fee_status;
  const feeOk = !!feeState && ["paid", "waived", "none"].includes(feeState);
  const offer = ((offs ?? []) as { status: string; created_at: string; accepted_at: string | null; decided_at: string | null }[]).find((o) => ["waiting_approval", "offered", "accepted", "admitted"].includes(o.status));
  const steps: [string, boolean, string | null | undefined][] = [
    ["Sent", !!a.submitted_at, a.submitted_at],
    ["Documents", docsOk, null],
    ["Fee", feeOk, null],
    ["Checked", a.status === "verified", a.status === "verified" ? a.reviewed_at : null],
    ["Offered", !!offer, offer?.created_at],
    ["Accepted", !!offer && ["accepted", "admitted"].includes(offer.status), offer?.accepted_at],
    ["Admitted", offer?.status === "admitted", offer?.status === "admitted" ? offer.decided_at : null],
  ];
  const toCheck = ["submitted", "under_review"].includes(a.status);
  const nextStep = a.status === "draft" ? "Not sent yet" : ["withdrawn", "rejected"].includes(a.status) ? "Closed"
    : offer ? ({ waiting_approval: "Approve the offer", offered: "Applicant to accept", accepted: "Complete the admission", admitted: "Admitted" }[offer.status] ?? "")
    : a.status === "returned" ? "Applicant to send changes" : !docsOk ? "Check the documents" : !feeOk ? "Collect the fee" : toCheck ? "Check the details" : "Make an offer";

  const quick = (
    <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[12.5px]">
              {mobile && <a href={`tel:+${intl}`} className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover"><ActionMark kind="call" size={38} />Call</a>}
              {mobile && <a href={`https://wa.me/${intl}`} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover"><ActionMark kind="whatsapp" size={38} />WhatsApp</a>}
              {a.lead_id && <Link href={`/leads/${a.lead_id}`} className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover"><ActionMark kind="note" size={38} />Enquiry</Link>}
            </div>
  );
  const details = (
    <Section title="Details">
            <Facts rows={filled([
              ["Mobile", mobile ? <PhoneTools key="p" phone={mobile} label={phoneText(mobile)} /> : ""],
              ["Email", who?.email ? <span key="e" className="break-all">{String(who.email)}</span> : ""],
              ["Date of birth", fmtDate(String(a.dob ?? ""))],
              ["Gender", a.gender ? <span key="g" className="capitalize">{String(a.gender)}</span> : ""],
              ["Category", CAT[String(a.category)] ?? ""],
              ["Disability", a.pwd ? "Yes" : "No"],
              ["Domicile", String(a.domicile_state ?? "")],
              ["Address", String(a.address ?? "")],
              ["Parent", a.parent_name || a.parent_phone ? <span key="pa">{String(a.parent_name ?? "")}{a.parent_phone ? <span className="block font-normal text-cx-text-2">{phoneText(String(a.parent_phone))}</span> : null}</span> : ""],
            ])} />
          </Section>
  );
  const formInfo = (
    <Section title="Form">
            <Facts rows={filled([
              ["Name", f.name],
              ["Sent", a.submitted_at ? when(a.submitted_at) : ""],
              ["Last checked", a.reviewed_at ? when(a.reviewed_at) : ""],
              ["Version", sentOn == null ? "" : <span key="v">{sentOn}{latest > sentOn && <span className="block font-normal text-cx-warn">Form changed since</span>}</span>],
              ["Note", a.review_note ?? ""],
            ])} />
          </Section>
  );
  const check = canReview && (
                <Panel button="Check application" title="Check application" className={toCheck ? btnPrimary : btnGhost}>
                  <ActionForm action={reviewApplication} className="space-y-4">
                    <input type="hidden" name="application" value={a.id} />
                    <div><label htmlFor="review-status" className={labelCls}>Result</label>
                      <select id="review-status" name="status" defaultValue={a.status === "submitted" ? "under_review" : "verified"} className={inputCls}>
                        <option value="under_review">Being checked</option>
                        <option value="verified">Checked, details are right</option>
                        <option value="returned">Send back for changes</option>
                        {ctx.isHead && <option value="rejected">Not accepted</option>}
                      </select></div>
                    <div><label htmlFor="note" className={labelCls}>Note to the applicant</label>
                      <textarea id="note" name="note" rows={3} maxLength={1000} data-req-if="status=returned|rejected" className={inputCls} /></div>
                    <Submit className={btnPrimary} pending="Saving">Save</Submit>
                  </ActionForm>
                </Panel>
              );
  const education = (
    <Section title="Programme and education">
            <Grid rows={filled([
              ["First choice", prog(a.programme1_id)],
              ["Second choice", prog(a.programme2_id)],
              ["Third choice", prog(a.programme3_id)],
              ["Last exam", [a.last_exam, a.last_exam_board].filter(Boolean).join(", ")],
              ["Marks", a.result_awaited ? "Result awaited" : a.last_exam_pct != null ? `${a.last_exam_pct}%` : ""],
              ["Entrance exam", [a.entrance_exam, a.entrance_score].filter(Boolean).join(": ")],
              ["Hostel", a.wants_hostel ? "May need a room" : ""],
              ["Transport", a.wants_transport ? "May need transport" : ""],
            ])} />
          </Section>
  );
  const documents = (
    <OfficeDocuments application={a.id} docs={docs as DocsView | null} canCheck={ctx.isVerifier && a.status !== "draft"} />
  );
  const feesBox = (
    <OfficeFees application={a.id} fees={fees as FeesView | null} canRecord={ctx.isVerifier && !["withdrawn", "rejected"].includes(a.status)} isHead={ctx.isHead} />
  );
  const offerBox = a.status !== "draft" && <OfficeOffer ctx={ctx} application={a.id} status={a.status} programmes={[a.programme1_id, a.programme2_id, a.programme3_id].map(Number).filter((n, i, l) => n > 0 && l.indexOf(n) === i).map((n) => ({ id: n, name: prog(n) }))} checklist={(docs as DocsView | null)?.checklist ?? []} payments={(fees as FeesView | null)?.payments ?? []} />;
  const selection = a.status !== "draft" && <OfficeSelection ctx={ctx} application={a.id} programmeIds={[a.programme1_id, a.programme2_id, a.programme3_id].map(Number).filter((n) => n > 0)} canBook={(ctx.isCounsellor || ctx.isVerifier) && ["submitted", "under_review", "verified"].includes(a.status)} />;
  const answers = f.fields.length > 0 && (
            <Section title="Answers">
              <Grid rows={f.fields.filter((q) => q.type !== "section" && !hidden.has(q.key)).map((q) => [q.label, a.answers?.[q.key] || <span key={q.key} className="font-normal text-cx-faint">Not answered</span>])} />
            </Section>
          );
  const phone = await onPhone();
  if (phone) {
    return (
      <PhoneApplication
        name={name} no={a.app_no} marks={pct == null ? null : Math.round(pct)} chip={<AppChip status={a.status} />} quick={quick} step={nextStep} check={check}
        steps={steps.map(([n, done]) => [n, done])} documents={documents} fees={feesBox} offer={offerBox} selection={selection} education={education} details={details} form={formInfo} answers={answers}
      />
    );
  }

  return (
    <div>
      <PageHeader title="Applicant" back={{ href: "/applications", label: "All applications" }} />
      <div className="grid items-start gap-4 lg:grid-cols-[330px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className="edge rounded-xl bg-white p-5">
            <div className="flex items-center gap-3.5">
              <Letter name={name} size={56} />
              <div className="min-w-0"><h2 className="break-words text-[18px] font-semibold leading-6 tracking-[-0.01em]">{name}</h2><p className="text-[13px] text-cx-muted">{a.app_no}</p></div>
            </div>
            <div className="mt-3.5"><AppChip status={a.status} /></div>
            {quick}
          </section>

          {details}
          {formInfo}
        </div>

        <div className="min-w-0 space-y-4">
          <section aria-label="Progress" className="edge overflow-x-auto rounded-xl bg-white px-3 py-5">
            <ol className="flex min-w-[560px]">
              {steps.map(([n, done, at], i) => (
                <li key={n} className="relative flex-1 text-center">
                  {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[13px] mr-[17px] h-[2px] w-[calc(100%-34px)] ${done ? "bg-cx-blue" : "bg-[#dfe3ec]"}`} />}
                  <span className={`relative mx-auto flex h-7 w-7 items-center justify-center rounded-full ${done ? (n === "Admitted" ? "bg-[#16a765]" : "bg-cx-blue") + " text-white" : "bg-[#e9ecf3] text-[#8a90a0]"}`}>
                    {done ? <svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.3 4.6-5" /></svg> : <span className="h-2 w-2 rounded-full bg-current" />}
                  </span>
                  <span className={`mt-2 block text-[13px] ${done ? "font-medium" : "text-cx-muted"}`}>{n}<span className="sr-only">{done ? ", done" : ", not yet"}</span></span>
                  <span className="block text-[12px] text-cx-muted">{done && at ? fmtDate(at.slice(0, 10)) : ""}</span>
                </li>
              ))}
            </ol>
          </section>

          <div className="edge grid overflow-hidden rounded-xl bg-white sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="flex items-center justify-center gap-4 px-6 py-4">
              {pct != null && <Dial value={Math.round(pct)} />}
              <span className="text-[13px]"><span className="block font-semibold">{pct != null ? "Marks" : a.result_awaited ? "Result awaited" : "No marks"}</span><span className="text-cx-muted">{String(a.last_exam ?? "")}</span></span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cx-line bg-[#e9f3fe] px-5 py-4 sm:border-t-0">
              <div className="min-w-0"><span className="block text-[12.5px] text-cx-text-2">Next step</span><span className="block text-[14.5px] font-semibold">{nextStep}</span></div>
              {check}
            </div>
          </div>

          {education}
          {documents}
          {feesBox}
          {offerBox}
          {selection}
          {answers}
        </div>
      </div>
    </div>
  );
}
