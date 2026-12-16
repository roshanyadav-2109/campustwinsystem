import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { newPublicCode } from "../actions";

export const metadata = { title: "Enquiry form" };
export const dynamic = "force-dynamic";

// The public enquiry form: its address, how to put it on the website, and the consent wording visitors agree to.
export default async function FormSetup() {
  const ctx = await requireHead();
  const h = await headers();
  const { data } = await loose(ctx.db).from("settings").select("consent_text, consent_version").eq("org_id", ctx.org.id).maybeSingle();
  const s = data as { consent_text: string; consent_version: number } | null;
  const url = ctx.publicCode ? `https://${h.get("host") ?? ""}/enquire/${ctx.publicCode}` : null;
  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="Enquiry form" sub="A short public form for your website, social media and QR posters. Every enquiry lands in All enquiries and goes to a counsellor by your rules." />
      <Section title="The form's address">
        {url ? (
          <div className="space-y-3">
            <input readOnly aria-label="Enquiry form address" value={url} className={inputCls} />
            <p className="text-[13px] text-cx-text-2"><a href={url} target="_blank" rel="noreferrer" className={linkCls}>Open the form</a>. Add <code className="rounded bg-cx-raised px-1">?utm_source=...&amp;utm_campaign=...</code> to the address and the tags are kept on each enquiry. For one link per campaign, use the landing page links in Sources and campaigns.</p>
            <p className="text-[13px] text-cx-text-2">On your website: link a button to this address, or show it in a frame:</p>
            <pre className="overflow-x-auto rounded-md bg-cx-raised p-3 text-[12px] text-cx-text">{`<a href="${url}">Enquire now</a>`}</pre>
            <ActionForm action={newPublicCode}><Submit className={btnQuiet} pending="Making">Make a new address (the old one stops working)</Submit></ActionForm>
          </div>
        ) : <p className="text-[13.5px] text-cx-text-2">Save the institution settings first.</p>}
      </Section>
      <Section title="Consent wording" desc="Visitors must tick this before the form is sent (DPDP). Change it in Settings; every enquiry keeps the version it agreed to.">
        <p className="text-[13.5px] leading-6 text-cx-text">{s?.consent_text}</p>
        <p className="mt-1 text-[12px] text-cx-muted">Version {s?.consent_version ?? 1}</p>
      </Section>
      <Section title="Messages">
        <p className="text-[13.5px] leading-6 text-cx-text-2">No thank-you SMS, WhatsApp or email is sent yet: Eternity sends messages only through the institution&apos;s own provider, which is not connected. Visitors see a thank-you page with their enquiry number.</p>
      </Section>
    </div>
  );
}
