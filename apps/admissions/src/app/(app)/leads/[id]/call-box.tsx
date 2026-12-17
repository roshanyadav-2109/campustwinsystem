import { OUTCOMES, TEMPERATURES } from "@/lib/leads";
import { CALL_DIRECTIONS } from "@/lib/channels";
import { Section, inputCls, inputBase, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { logCall } from "./channel-actions";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// A call with its length and direction.
export function CallBox({ leadId }: { leadId: number }) {
  return (
    <Section title="Log a call">
      <ActionForm action={logCall} reset className="space-y-3">
        <input type="hidden" name="lead" value={leadId} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="call-dir" className={labelCls}>Direction</label>
            <select id="call-dir" name="direction" defaultValue="out" className={inputCls}>{CALL_DIRECTIONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          <div><label htmlFor="call-outcome" className={labelCls}>Result<Req /></label>
            <select id="call-outcome" name="outcome" required defaultValue="" className={inputCls}><option value="">Choose</option>{OUTCOMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          <div><label htmlFor="call-temp" className={labelCls}>Interest now</label>
            <select id="call-temp" name="temperature" defaultValue="" className={inputCls}><option value="">Unchanged</option>{TEMPERATURES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="call-min" className={labelCls}>Minutes</label><input id="call-min" name="minutes" type="number" min={0} max={1439} defaultValue={0} className={`${inputBase} w-24`} /></div>
          <div><label htmlFor="call-sec" className={labelCls}>Seconds</label><input id="call-sec" name="seconds" type="number" min={0} max={59} defaultValue={0} className={`${inputBase} w-24`} /></div>
        </div>
        <div><label htmlFor="call-note" className={labelCls}>Notes</label><textarea id="call-note" name="note" rows={2} maxLength={1000} className={inputCls} /></div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="call-next" className={labelCls}>Next follow-up</label><input id="call-next" name="next_follow_up_at" type="datetime-local" className={inputBase} /></div>
          <label className="flex items-center gap-2 pb-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="no_follow_up" className="h-4 w-4 accent-cx-text" /> Nothing planned</label>
          <Submit className={btnPrimary} pending="Saving">Log the call</Submit>
        </div>
      </ActionForm>
    </Section>
  );
}
