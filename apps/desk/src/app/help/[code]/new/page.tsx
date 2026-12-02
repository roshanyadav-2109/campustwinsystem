import Link from "next/link";
import { notFound } from "next/navigation";
import { publicDb, isCode } from "@/lib/public";
import { storageReady } from "@/lib/r2";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit, Toaster } from "@/components/action-form";
import { FormRender } from "@/components/form-render";
import { ArticleSuggest } from "@/components/article-suggest";
import { AttachmentPicker } from "@/components/attachment-picker";
import { Remember } from "@/components/queue-tools";
import type { TypeSpec } from "@/lib/forms";
import { submitTicket, presignPortal } from "../actions";

export const metadata = { title: "Ask us" };
export const dynamic = "force-dynamic";

// The request form for one kind of request (fields come from the form the desk set up for it).
export default async function NewRequest({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ type?: string }> }) {
  const { code } = await params;
  if (!isCode(code)) notFound();
  const typeId = Number((await searchParams).type) || null;
  const { data: info } = await publicDb().rpc("portal_info", { p_code: code, p_audience: null });
  const pi = info as { org_id: string; name: string; colour: string; form_open: boolean; types: TypeSpec[] } | null;
  if (!pi) notFound();
  const ty = typeId ? pi.types.find((t) => t.id === typeId) : undefined;
  if (typeId && !ty) notFound();
  if (!typeId && pi.types.length) notFound();
  const bar = /^#[0-9a-fA-F]{6}$/.test(pi.colour) ? pi.colour : "#111827";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center px-4 text-white" style={{ backgroundColor: bar }}>
        <span className="text-[15px] font-semibold">{pi.name}</span>
        <span className="ml-2 text-[13px] text-white/70">Help</span>
      </header>
      <main className="mx-auto w-full max-w-[640px] px-4 pb-16 pt-8">
        <Link href={`/help/${code}`} className="text-[13px] text-cx-link hover:underline">Back to help</Link>
        <h1 className="mt-2 text-[22px] font-semibold leading-8 text-cx-text">{ty?.name ?? "Send us a request"}</h1>
        {ty?.description && <p className="mt-0.5 text-[13.5px] text-cx-muted">{ty.description}</p>}
        {!pi.form_open ? <p className="mt-4 text-[14px] text-cx-text-2">Requests are not being taken here at the moment.</p> : (
          <ActionForm action={submitTicket} className="mt-4 space-y-3 rounded-[10px] border border-cx-line bg-cx-card p-5">
            <input type="hidden" name="code" value={code} />
            {ty && <input type="hidden" name="type_id" value={ty.id} />}
            <Remember store={`desk-requester-${code}`} fields={["requester_name", "requester_phone", "requester_email"]} unless="anonymous" when="remember_me" />
            <div aria-hidden className="absolute -left-[9999px]"><label htmlFor="website">Website</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
            {ty?.anonymous_allowed && (
              <label className="flex items-start gap-2 rounded-md border border-cx-line bg-cx-raised p-3 text-[13.5px] text-cx-text-2">
                <input type="checkbox" name="anonymous" className="mt-0.5 accent-cx-text" />
                <span><b className="font-medium text-cx-text">File anonymously.</b> Your name and contact are not recorded. You can follow the request only through the private link you receive.</span>
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="requester_name" className={labelCls}>Your name{ty?.anonymous_allowed ? " (not needed if anonymous)" : ""}</label><input id="requester_name" name="requester_name" maxLength={150} required={!ty?.anonymous_allowed} autoComplete="name" className={inputCls} /></div>
              <div><label htmlFor="requester_phone" className={labelCls}>Phone (optional)</label><input id="requester_phone" name="requester_phone" type="tel" maxLength={20} autoComplete="tel" className={inputCls} /></div>
            </div>
            <div><label htmlFor="requester_email" className={labelCls}>Email (optional)</label><input id="requester_email" name="requester_email" type="email" autoComplete="email" className={inputCls} /></div>
            <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="remember_me" className="h-4 w-4 accent-cx-text" /> Remember my name and contact on this device (not on a shared computer)</label>
            {!ty && (
              <div>
                <label htmlFor="kind" className={labelCls}>This is a</label>
                <select id="kind" name="kind" defaultValue="request" className={inputCls}><option value="request">Request or question</option><option value="complaint">Complaint</option><option value="grievance">Formal grievance</option></select>
              </div>
            )}
            <div><label htmlFor="subject" className={labelCls}>Subject</label><input id="subject" name="subject" required maxLength={200} className={inputCls} /></div>
            <ArticleSuggest code={code} watch="subject" />
            {ty && <FormRender fields={ty.fields} />}
            <div><label htmlFor="description" className={labelCls}>Details</label><textarea id="description" name="description" required rows={5} maxLength={8000} className={inputCls} /></div>
            {storageReady() && <AttachmentPicker presign={presignPortal.bind(null, code, ty?.id ?? null)} media={!!ty?.allow_media} />}
            <Submit className={`${btnPrimary} w-full`} pending="Sending">Send</Submit>
            <p className="text-[12px] leading-5 text-cx-faint">You get a reference number and a private link to follow your request and reply. Anyone with the link can see the conversation, so keep it safe.</p>
          </ActionForm>
        )}
      </main>
      <Toaster />
    </div>
  );
}
