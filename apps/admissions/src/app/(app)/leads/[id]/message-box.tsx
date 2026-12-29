import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { CHANNELS, CHANNEL_NAME } from "@/lib/channels";
import { inputCls, labelCls, btnPrimary, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { sendMessage, optOut } from "./channel-actions";

type Tpl = { id: number; channel: string; name: string };

// One message to this enquiry (a template or free text), and the DPDP stop: consent withdrawn.
export async function MessageBox({ ctx, leadId, optedOutAt, optedOutBy, write }: { ctx: Ctx; leadId: number; optedOutAt: string | null; optedOutBy: string | null; /** the AI writer, only when it is switched on */ write?: React.ReactNode }) {
  const { data } = optedOutAt ? { data: [] } : await loose(ctx.db).from("template").select("id, channel, name").eq("org_id", ctx.org.id).eq("is_active", true).order("name");
  const tpls = (data ?? []) as Tpl[];
  if (optedOutAt) {
    return (
      <div>
        <p role="status" className="text-[13.5px] text-cx-text">Consent withdrawn on {fmtDate(optedOutAt.slice(0, 10))}. No messages are sent to this person.</p>
        {optedOutBy && <p className="mt-1 text-[12.5px] text-cx-muted">{optedOutBy}</p>}
      </div>
    );
  }
  return (
    <div>
      <ActionForm action={sendMessage} reset className="space-y-3">
        <input type="hidden" name="lead" value={leadId} />
        <div><label htmlFor="msg-tpl" className={labelCls}>Template</label>
          <select id="msg-tpl" name="template" defaultValue="" className={inputCls}>
            <option value="">Write my own</option>
            {tpls.map((t) => <option key={t.id} value={t.id}>{t.name} ({CHANNEL_NAME[t.channel] ?? t.channel})</option>)}
          </select></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="msg-ch" className={labelCls}>Channel</label>
            <select id="msg-ch" name="channel" defaultValue="email" className={inputCls}>{CHANNELS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          <div><label htmlFor="msg-sub" className={labelCls}>Subject (email)</label><input id="msg-sub" name="subject" maxLength={200} className={inputCls} /></div>
        </div>
        <div><div className="flex items-end justify-between gap-3"><label htmlFor="msg-body" className={labelCls}>Message</label>{write}</div><textarea id="msg-body" name="body" rows={9} maxLength={4000} className={inputCls} /></div>
        <Submit className={btnPrimary} pending="Saving">Send</Submit>
      </ActionForm>
      <details className="mt-4 border-t border-cx-line pt-3">
        <summary className="cursor-pointer text-[13px] text-cx-text-2">Stop contacting (consent withdrawn)</summary>
        <ActionForm action={optOut} className="mt-3 space-y-3">
          <input type="hidden" name="lead" value={leadId} />
          <div><label htmlFor="optout-note" className={labelCls}>How did they ask?<span className="text-cx-bad" aria-hidden="true"> *</span></label>
            <input id="optout-note" name="note" required maxLength={150} placeholder="Asked on a call" className={inputCls} /></div>
          <ConfirmSubmit className={btnDanger} message="Stop all messages to this person? This is kept on the record." pending="Saving">Stop contacting</ConfirmSubmit>
        </ActionForm>
      </details>
    </div>
  );
}
