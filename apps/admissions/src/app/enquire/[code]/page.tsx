import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { EnquiryForm } from "./form";
import { PortalFrame } from "@/app/apply/[code]/portal-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admission enquiry", robots: { index: false } };

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

// The public enquiry form of one institution: /enquire/<public code>[?src=<source key>&utm_...]. No sign-in. Shows the institution's
// name, its programmes open this cycle and its consent wording; nothing else of the institution is read.
export default async function Enquire({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { code } = await params;
  const sp = await searchParams;
  if (!/^[a-z0-9]{6,20}$/.test(code)) notFound();
  const adm = serviceClient("adm");
  const { data: s } = await adm.from("settings").select("org_id, display_name, brand_name, consent_text").eq("public_code", code).maybeSingle();
  const st = s as { org_id: string; display_name: string | null; brand_name: string | null; consent_text: string } | null;
  if (!st) notFound();
  const { data: progs } = await adm.from("programme").select("id, name, campus").eq("org_id", st.org_id).eq("is_open", true).order("sort").order("name");
  const programmes = ((progs ?? []) as { id: number; name: string; campus: string | null }[]).map((p) => ({ id: p.id, name: p.campus ? `${p.name} (${p.campus})` : p.name }));
  const utm: Record<string, string> = {};
  for (const k of UTM) { const v = sp[k]; if (typeof v === "string" && v) utm[k] = v.slice(0, 120); }
  const name = st.brand_name ?? st.display_name ?? "Admissions";
  return (
    <PortalFrame name={name} title="Admission enquiry">
      <EnquiryForm code={code} programmes={programmes} consent={st.consent_text} utm={utm} src={typeof sp.src === "string" ? sp.src.slice(0, 64) : ""} />
    </PortalFrame>
  );
}
