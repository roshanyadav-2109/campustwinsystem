import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { APP_STATUS, CODE_RE, portalRpc, portalToken, type PortalForm, type PortalPublic } from "@/lib/portal";
import { PortalFrame } from "../../portal-frame";
import { serviceClient } from "@/lib/service";
import { ApplicationForm } from "./application-form";
import { DocumentsAndFees } from "./documents-fees";
import { TestsAndInterviews } from "./selection";
import { OfferSection } from "./offers";
import { LoanOptions } from "./loans";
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
  return (
    <PortalFrame name={pub.name}>
      <p className="text-[13px]"><Link href={`/apply/${code}`} className="font-medium text-cx-link hover:underline">Your applications</Link></p>
      <h1 className="mt-2 text-[22px] font-semibold text-cx-text">{data.form.name}</h1>
      <p className="mt-1 text-[13.5px] text-cx-muted">{a?.app_no ? `${a.app_no} · ` : ""}{APP_STATUS[a?.status ?? "draft"]}{data.form.closes_on ? ` · closes ${data.form.closes_on}` : ""}</p>
      {a?.status === "returned" && a.review_note && <p role="status" className="mt-3 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">The office asks: {a.review_note}</p>}
      {data.form.instructions && <p className="mt-3 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{data.form.instructions}</p>}
      <div className="mt-5"><ApplicationForm code={code} data={data} consent={pub.consent_text} codes={await programmeCodes(data.programmes.map((p) => p.id))} school={await isSchool(code)} /></div>
      {a?.id ? <DocumentsAndFees code={code} token={token} application={a.id} formId={Number(id)} status={a.status ?? "draft"} pay={pay || undefined} /> : null}
      {a?.id && a.status && a.status !== "draft" ? <TestsAndInterviews code={code} token={token} application={a.id} formId={Number(id)} msg={sel || undefined} /> : null}
      {a?.id && a.status && a.status !== "draft" ? <OfferSection code={code} token={token} application={a.id} formId={Number(id)} status={a.status} msg={off || undefined} /> : null}
      {a?.id && a.status && a.status !== "draft" ? <Scholarships code={code} token={token} application={a.id} formId={Number(id)} msg={sch || undefined} /> : null}
      {a?.id && a.status && a.status !== "draft" ? <LoanOptions code={code} token={token} application={a.id} formId={Number(id)} /> : null}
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
