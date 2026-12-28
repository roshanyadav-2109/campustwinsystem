import { OUTCOMES, TEMPERATURES } from "@/lib/leads";
import { CALL_DIRECTIONS } from "@/lib/channels";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { logCall } from "./channel-actions";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// A call with its length and direction.
export function CallBox({ leadId }: { leadId: number }) {
  return (
      <ActionForm action={logCall} reset className="space-y-4">
        <input type="hidden" name="lead" value={leadId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="call-dir" className={labelCls}>Direction</label>
            <select id="call-dir" name="direction" defaultValue="out" className={inputCls}>{CALL_DIRECTIONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          <div><label htmlFor="call-outcome" className={labelCls}>Result<Req /></label>
            <select id="call-outcome" name="outcome" required defaultValue="" className={inputCls}><option value="">Choose</option>{OUTCOMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          <div className="sm:col-span-2"><label htmlFor="call-temp" className={labelCls}>Interest now</label>
            <select id="call-temp" name="temperature" defaultValue="" className={inputCls}><option value="">Unchanged</option>{TEMPERATURES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label htmlFor="call-min" className={labelCls}>Minutes</label><input id="call-min" name="minutes" type="number" min={0} max={1439} defaultValue={0} className={inputCls} /></div>
          <div><label htmlFor="call-sec" className={labelCls}>Seconds</label><input id="call-sec" name="seconds" type="number" min={0} max={59} defaultValue={0} className={inputCls} /></div>
        </div>
        <div><label htmlFor="call-note" className={labelCls}>Notes</label><textarea id="call-note" name="note" rows={3} maxLength={1000} className={inputCls} /></div>
        <div className="space-y-3">
          <div><label htmlFor="call-next" className={labelCls}>Next follow-up</label><input id="call-next" name="next_follow_up_at" type="datetime-local" className={inputCls} /></div>
          <label className="flex items-center gap-2"><input type="checkbox" name="no_follow_up" className="h-4 w-4 accent-cx-blue" /> Nothing planned</label>
        </div>
        <Submit className={btnPrimary} pending="Saving">Log the call</Submit>
      </ActionForm>
  );
}
