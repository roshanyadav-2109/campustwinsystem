import { CHANNELS, EVENTS, PLACEHOLDERS } from "@/lib/channels";
import { inputCls, labelCls } from "@/components/ui";

export type Template = { id: number; channel: string; name: string; subject: string | null; body: string; dlt_id: string | null; wa_name: string | null; event: string | null; is_active: boolean; category?: string | null };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export function TemplateFields({ t }: { t?: Template }) {
  const k = t ? `-${t.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div><label htmlFor={`tn${k}`} className={labelCls}>Name<Req /></label><input id={`tn${k}`} name="name" required maxLength={80} defaultValue={t?.name ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`tc${k}`} className={labelCls}>Channel<Req /></label>
        <select id={`tc${k}`} name="channel" required defaultValue={t?.channel ?? "email"} className={inputCls}>{CHANNELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div className="sm:col-span-2"><label htmlFor={`ts${k}`} className={labelCls}>Email subject</label><input id={`ts${k}`} name="subject" maxLength={200} defaultValue={t?.subject ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label htmlFor={`tb${k}`} className={labelCls}>Message<Req /></label>
        <textarea id={`tb${k}`} name="body" required rows={5} minLength={2} maxLength={4000} defaultValue={t?.body ?? ""} className={inputCls} />
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]"><span className="text-cx-muted">Fills in by itself</span>{PLACEHOLDERS.map((p) => <code key={p} className="rounded bg-[#f6f7fb] px-1.5 py-0.5 text-cx-text-2">{p}</code>)}</div>
        <p className="mt-1.5 text-[12px] text-cx-muted">An SMS is at most 480 letters.</p></div>
      <div><label htmlFor={`td${k}`} className={labelCls}>Registered SMS template id</label><input id={`td${k}`} name="dlt_id" maxLength={25} inputMode="numeric" defaultValue={t?.dlt_id ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`tw${k}`} className={labelCls}>WhatsApp template name</label><input id={`tw${k}`} name="wa_name" maxLength={512} placeholder="offer_letter" defaultValue={t?.wa_name ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`tk${k}`} className={labelCls}>SMS kind</label>
        <select id={`tk${k}`} name="category" defaultValue={t?.category ?? "service"} className={inputCls}><option value="service">Service, any time</option><option value="promo">Promotional, 10 am to 9 pm</option></select></div>
      <div><label htmlFor={`te${k}`} className={labelCls}>Send by itself when</label>
        <select id={`te${k}`} name="event" defaultValue={t?.event ?? ""} className={inputCls}><option value="">Never, only when I send it</option>{EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <label className="flex items-center gap-2 pt-6 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={t ? t.is_active : true} className="h-4 w-4 accent-[#2b4fd8]" /> In use</label>
    </div>
  );
}
