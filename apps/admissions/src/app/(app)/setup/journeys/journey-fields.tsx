import { PickField } from "@/components/picker";
import { sourceOptions } from "@/lib/options";
import { STAGES } from "@/lib/leads";
import { inputCls, labelCls } from "@/components/ui";
import { STOPS, TRIGGERS } from "./words";

export type Journey = { id: number; name: string; trigger: string; stage: string | null; source_id: number | null; utm_campaign: string | null; stop_on: string[]; day_cap: number; office_hours: boolean; status: string };

export function JourneyFields({ j, sources }: { j?: Journey; sources: { id: number; name: string; kind: string }[] }) {
  const stops = j?.stop_on ?? ["applied", "opted_out", "lost", "admitted"];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {j && <input type="hidden" name="id" value={j.id} />}
      <div className="sm:col-span-2"><label className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input name="name" required maxLength={80} defaultValue={j?.name ?? ""} placeholder="Welcome new enquiries" className={inputCls} /></div>
      <div><label className={labelCls}>Starts when<span className="text-cx-bad" aria-hidden="true"> *</span></label><select name="trigger" defaultValue={j?.trigger ?? "new_enquiry"} className={inputCls}>{TRIGGERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Stage (when it starts on a stage)</label>
        <select name="stage" defaultValue={j?.stage ?? ""} className={inputCls}><option value="">Not needed</option>{STAGES.filter(([k]) => k !== "admitted" && k !== "lost").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Only enquiries from (optional)</label>
        <PickField id="pick-source_id" name="source_id" defaultValue={String(j?.source_id ?? "")} className={inputCls} options={[["", "Any source", { icon: "announcements" }], ...sourceOptions(sources)]} /></div>
      <div><label className={labelCls}>Only this ad campaign (optional)</label><input name="utm_campaign" defaultValue={j?.utm_campaign ?? ""} placeholder="Campaign name in the link" className={inputCls} /></div>
      <fieldset className="sm:col-span-2"><legend className={labelCls}>Stop when</legend>
        <div className="flex flex-wrap gap-4">{STOPS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="stop_on" value={k} defaultChecked={stops.includes(k)} className="h-4 w-4 accent-cx-text" />{l}</label>)}</div>
      </fieldset>
      <div><label className={labelCls}>Most messages a day to one person</label><input name="day_cap" type="number" min={1} max={10} defaultValue={j?.day_cap ?? 2} className={inputCls} /></div>
      <label className="flex items-center gap-2 pt-6 text-[13.5px] text-cx-text"><input type="checkbox" name="office_hours" defaultChecked={j ? j.office_hours : true} className="h-4 w-4 accent-cx-text" /> Send only between 9 am and 8 pm</label>
    </div>
  );
}
