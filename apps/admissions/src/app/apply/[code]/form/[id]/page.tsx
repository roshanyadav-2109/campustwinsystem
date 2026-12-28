import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { APP_STATUS, CODE_RE, portalRpc, portalToken, type PortalForm, type PortalPublic } from "@/lib/portal";
import { PortalFrame, Steps } from "../../portal-frame";
import { btnGhost, Chip } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import { ApplicationForm } from "./application-form";
import { DocumentsAndFees } from "./documents-fees";
import { TestsAndInterviews } from "./selection";
import { OfferSection } from "./offers";
import { LoanOptions } from "./loans";
import { TONE } from "../../views";
import { onPhone } from "@/phone/on-phone";
import { PhoneApplication } from "@/phone/public/application";
import { Scholarships } from "./scholarships";

export const dynamic = "force-dynamic";
export const metadata = { title: "Application", robots: { index: false } };

export default async function FormPage({ params, searchParams }: { params: Promise<{ code: string; id: string }>; searchParams: Promise<{ pay?: string; sel?: string; off?: string; sch?: string }> }) {
  const { code, id } = await params;
  const sp = await searchParams;
  const pay = (sp.pay ?? "").slice(0, 200), sel = (sp.sel ?? "").slice(0, 200), off = (sp.off ?? "").slice(0, 200), sch = (sp.sch ?? "").slice(0, 200);
  if (!CODE_RE.test(code) || !/^\d{1,18}$/.test(id)) notFound();
  const token = await portalToken();
  if (!token) redirect(`/apply/${code}`);
  const [{ data: pub }, { data }] = await Promise.all([
    portalRpc<PortalPublic>("portal_public", { p_code: code }),
    portalRpc<PortalForm>("portal_form", { p_code: code, p_token: token, p_form: Number(id) }),
  ]);
  if (!pub) notFound();
  if (!data) redirect(`/apply/${code}`);
  const a = data.application as { id?: number; status?: string; app_no?: string | null; review_note?: string | null } | null;
  const status = a?.status ?? "draft";
  const sent = !!a?.id && status !== "draft";
  const open = status === "draft" || status === "returned", ended = status === "withdrawn" || status === "rejected";
  const steps: [string, boolean][] | null = ended ? null : [["Fill in", !!a?.id], ["Send", !open], ["Office check", status === "verified"]];
  const note = status === "returned" ? a?.review_note ?? null : null;
  const closes = data.form.closes_on ? fmtDate(data.form.closes_on) : null;
  // the same pieces on a phone and on a computer; only their order and frame differ
  const form = <ApplicationForm code={code} data={data} consent={pub.consent_text} codes={await programmeCodes(data.programmes.map((p) => p.id))} school={await isSchool(code)} />;
  const documents = a?.id ? <DocumentsAndFees code={code} token={token} application={a.id} formId={Number(id)} status={status} pay={pay || undefined} /> : null;
  const tests = sent && a?.id ? <TestsAndInterviews code={code} token={token} application={a.id} formId={Number(id)} msg={sel || undefined} /> : null;
  const offer = sent && a?.id ? <OfferSection code={code} token={token} application={a.id} formId={Number(id)} status={status} msg={off || undefined} /> : null;
  const scholarships = sent && a?.id ? <Scholarships code={code} token={token} application={a.id} formId={Number(id)} msg={sch || undefined} /> : null;
  const loans = sent && a?.id ? <LoanOptions code={code} token={token} application={a.id} formId={Number(id)} /> : null;
  if (await onPhone()) {
    return <PhoneApplication name={pub.name} back={`/apply/${code}`} title={data.form.name} no={a?.app_no ?? null} closes={closes} steps={steps} open={open} note={note} instructions={data.form.instructions}
      state={{ tone: TONE[status] ?? "off", text: status === "draft" ? "Draft" : status === "returned" ? "Returned" : APP_STATUS[status] ?? status }}
      form={form} documents={documents} tests={tests} offer={offer} scholarships={scholarships} loans={loans} />;
  }
  return (
    <PortalFrame wide name={pub.name} title={data.form.name}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href={`/apply/${code}`} className={btnGhost}>Your applications</Link>
        <p className="text-right text-[13px] text-cx-muted">{a?.app_no && <span className="block">{a.app_no}</span>}{closes && <span className="block">Closes {closes}</span>}</p>
      </div>
      {steps ? <Steps items={steps} /> : <p className="text-center"><Chip tone={TONE[status] ?? "off"}>{APP_STATUS[status]}</Chip></p>}
      {note && <p role="status" className="mt-4 rounded-lg bg-[#fff1f3] px-4 py-3 text-[14px] text-cx-bad">{note}</p>}
      {data.form.instructions && <p className="mt-4 whitespace-pre-line rounded-lg bg-[#f6f7fb] px-4 py-3 text-[14px] leading-6 text-cx-text-2">{data.form.instructions}</p>}
      <div className="mt-5">{form}</div>
      {documents}
      {tests}
      {offer}
      {scholarships}
      {loans}
    </PortalFrame>
  );
}

// the programme codes the form's conditions compare with ("programme is MBA"), for the programmes this form offers
async function programmeCodes(ids: number[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const { data } = await serviceClient("adm").from("programme").select("id, code").in("id", ids.slice(0, 200));
  return Object.fromEntries(((data ?? []) as { id: number; code: string }[]).map((p) => [String(p.id), p.code]));
}

async function isSchool(code: string): Promise<boolean> {
  const { data } = await serviceClient("adm").from("settings").select("org_kind").eq("public_code", code).maybeSingle();
  return (data as { org_kind?: string } | null)?.org_kind === "school";
}
