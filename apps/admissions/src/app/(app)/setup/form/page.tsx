import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Chip, inputCls, labelCls, btnPrimary, btnQuiet, linkCls } from "@/components/ui";
import Link from "next/link";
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
    <div>
      <PageHeader title="Enquiry form">
        {url && <a href={url} target="_blank" rel="noreferrer" className={btnPrimary}>Open the form</a>}
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="The form's address">
          {url ? (
            <div className="space-y-4">
              <input readOnly aria-label="Enquiry form address" value={url} className={inputCls} />
              <div>
                <p className={labelCls}>Button for your website</p>
                <pre className="overflow-x-auto rounded-md bg-[#f6f7fb] p-3 text-[12px] text-cx-text">{`<a href="${url}">Enquire now</a>`}</pre>
              </div>
              <p className="text-[12.5px] text-cx-muted">For one link for each campaign, use <Link href="/setup/sources" className={linkCls}>Sources and campaigns</Link>.</p>
              <ActionForm action={newPublicCode}><Submit className={btnQuiet} pending="Making">Make a new address (the old one stops working)</Submit></ActionForm>
            </div>
          ) : <p className="text-[13.5px] text-cx-text-2">Save the <Link href="/settings/institution" className={linkCls}>institution settings</Link> first.</p>}
        </Section>
        <div className="space-y-4">
          <Section title={`Consent wording, version ${s?.consent_version ?? 1}`} right={<Link href="/settings/institution" className={linkCls}>Change</Link>}>
            <p className="text-[13.5px] leading-6 text-cx-text">{s?.consent_text}</p>
          </Section>
          <Section title="Thank-you message" right={<Chip tone="off">Not sent</Chip>}>
            <p className="text-[13.5px] text-cx-text-2">Visitors see a thank-you page with their enquiry number.</p>
          </Section>
        </div>
      </div>
    </div>
  );
}
