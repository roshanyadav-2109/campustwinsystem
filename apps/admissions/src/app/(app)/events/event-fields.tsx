import { PickField } from "@/components/picker";
import { sourceOptions } from "@/lib/options";
import { inputCls, labelCls } from "@/components/ui";
import { CHANNEL_NAME } from "@/lib/channels";

export type Ev = { id: number; kind: string; title: string; about: string | null; starts_at: string; ends_at: string | null; online_link: string | null; venue: string | null;
  capacity: number | null; programme_id: number | null; source_id: number | null; confirm_template_id: number | null; remind_template_id: number | null; remind_hours: number[]; slug: string; is_open: boolean };
export const KINDS: [string, string][] = [["webinar", "Webinar"], ["campus_visit", "Campus visit"], ["open_day", "Open day"], ["fair", "Education fair"], ["other", "Other"]];
const HOURS: [number, string][] = [[168, "1 week"], [72, "3 days"], [48, "2 days"], [24, "1 day"], [12, "12 hours"], [6, "6 hours"], [3, "3 hours"], [1, "1 hour"]];
const local = (t: string | null) => (t ? new Date(new Date(t).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16) : "");
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="border-t border-cx-line pt-4 first:border-0 first:pt-0"><h3 className="mb-3 text-[14px] font-semibold text-cx-text">{title}</h3><div className="grid gap-x-3 gap-y-3.5 sm:grid-cols-2">{children}</div></div>;
}

export function EventFields({ e, programmes, sources, templates }: { e?: Ev; programmes: { id: number; name: string }[]; sources: { id: number; name: string; kind: string }[]; templates: { id: number; name: string; channel: string }[] }) {
  const hrs = e?.remind_hours ?? [24, 1];
  const tpl = templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({CHANNEL_NAME[t.channel] ?? t.channel})</option>);
  return (
    <div className="space-y-4">
      {e && <input type="hidden" name="id" value={e.id} />}
      <Group title="Event">
        <div><label htmlFor="ev-kind" className={labelCls}>Kind<Req /></label><select id="ev-kind" name="kind" defaultValue={e?.kind ?? "webinar"} className={inputCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="ev-title" className={labelCls}>Name<Req /></label><input id="ev-title" name="title" required maxLength={120} defaultValue={e?.title ?? ""} className={inputCls} /></div>
        <div><label htmlFor="ev-start" className={labelCls}>Starts<Req /></label><input id="ev-start" name="starts_at" type="datetime-local" required defaultValue={local(e?.starts_at ?? null)} className={inputCls} /></div>
        <div><label htmlFor="ev-end" className={labelCls}>Ends</label><input id="ev-end" name="ends_at" type="datetime-local" defaultValue={local(e?.ends_at ?? null)} className={inputCls} /></div>
        <div><label htmlFor="ev-link" className={labelCls}>Online link</label><input id="ev-link" name="online_link" defaultValue={e?.online_link ?? ""} placeholder="https://meet..." className={inputCls} /></div>
        <div><label htmlFor="ev-venue" className={labelCls}>Venue</label><input id="ev-venue" name="venue" maxLength={200} defaultValue={e?.venue ?? ""} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="ev-about" className={labelCls}>About</label><textarea id="ev-about" name="about" rows={3} maxLength={4000} defaultValue={e?.about ?? ""} className={inputCls} /></div>
      </Group>
      <Group title="Registration">
        <div><label htmlFor="ev-cap" className={labelCls}>Places</label><input id="ev-cap" name="capacity" type="number" min={1} placeholder="No limit" defaultValue={e?.capacity ?? ""} className={inputCls} /></div>
        <div><label htmlFor="ev-prog" className={labelCls}>Programme</label><select id="ev-prog" name="programme_id" defaultValue={e?.programme_id ?? ""} className={inputCls}><option value="">All</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label htmlFor="ev-src" className={labelCls}>Source</label><PickField id="ev-src" name="source_id" defaultValue={String(e?.source_id ?? "")} className={inputCls} options={[["", "Make one for this event", { icon: "announcements" }], ...sourceOptions(sources)]} /></div>
        <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={e ? e.is_open : true} className="h-4 w-4 accent-[#2b4fd8]" /> Registration open</label>
      </Group>
      <Group title="Messages">
        <div><label htmlFor="ev-conf" className={labelCls}>Confirmation</label><select id="ev-conf" name="confirm_template_id" defaultValue={e?.confirm_template_id ?? ""} className={inputCls}><option value="">None</option>{tpl}</select></div>
        <div><label htmlFor="ev-rem" className={labelCls}>Reminder</label><select id="ev-rem" name="remind_template_id" defaultValue={e?.remind_template_id ?? ""} className={inputCls}><option value="">None</option>{tpl}</select></div>
        <fieldset className="sm:col-span-2"><legend className={labelCls}>Remind before</legend>
          <div className="flex flex-wrap gap-2">{HOURS.map(([h, l]) => <label key={h} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[#f6f7fb] px-2.5 text-[13px] text-cx-text has-[:checked]:bg-[#e9eefe]"><input type="checkbox" name="remind_hours" value={h} defaultChecked={hrs.includes(h)} className="h-4 w-4 accent-[#2b4fd8]" />{l}</label>)}</div>
        </fieldset>
        <p className="text-[12.5px] text-cx-muted sm:col-span-2">Message words: {"{{event}}"}, {"{{event_time}}"}, {"{{event_place}}"}</p>
      </Group>
    </div>
  );
}
