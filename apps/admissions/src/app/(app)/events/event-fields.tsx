import { inputCls, labelCls } from "@/components/ui";

export type Ev = { id: number; kind: string; title: string; about: string | null; starts_at: string; ends_at: string | null; online_link: string | null; venue: string | null;
  capacity: number | null; programme_id: number | null; source_id: number | null; confirm_template_id: number | null; remind_template_id: number | null; remind_hours: number[]; slug: string; is_open: boolean };
export const KINDS: [string, string][] = [["webinar", "Webinar"], ["campus_visit", "Campus visit"], ["open_day", "Open day"], ["fair", "Education fair"], ["other", "Other"]];
const HOURS: [number, string][] = [[168, "1 week"], [72, "3 days"], [48, "2 days"], [24, "1 day"], [12, "12 hours"], [6, "6 hours"], [3, "3 hours"], [1, "1 hour"]];
const local = (t: string | null) => (t ? new Date(new Date(t).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16) : "");

export function EventFields({ e, programmes, sources, templates }: { e?: Ev; programmes: { id: number; name: string }[]; sources: { id: number; name: string }[]; templates: { id: number; name: string; channel: string }[] }) {
  const hrs = e?.remind_hours ?? [24, 1];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {e && <input type="hidden" name="id" value={e.id} />}
      <div><label className={labelCls}>Kind *</label><select name="kind" defaultValue={e?.kind ?? "webinar"} className={inputCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Name *</label><input name="title" required maxLength={120} defaultValue={e?.title ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Starts *</label><input name="starts_at" type="datetime-local" required defaultValue={local(e?.starts_at ?? null)} className={inputCls} /></div>
      <div><label className={labelCls}>Ends</label><input name="ends_at" type="datetime-local" defaultValue={local(e?.ends_at ?? null)} className={inputCls} /></div>
      <div><label className={labelCls}>Online link (webinars)</label><input name="online_link" defaultValue={e?.online_link ?? ""} placeholder="https://meet..." className={inputCls} /></div>
      <div><label className={labelCls}>Venue (visits, fairs)</label><input name="venue" maxLength={200} defaultValue={e?.venue ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Places (blank: no limit)</label><input name="capacity" type="number" min={1} defaultValue={e?.capacity ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>For programme (optional)</label><select name="programme_id" defaultValue={e?.programme_id ?? ""} className={inputCls}><option value="">All</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div className="sm:col-span-2"><label className={labelCls}>About</label><textarea name="about" rows={3} maxLength={4000} defaultValue={e?.about ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Where people came from (blank: its own)</label><select name="source_id" defaultValue={e?.source_id ?? ""} className={inputCls}><option value="">Make one for this event</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label className={labelCls}>Confirmation message</label><select name="confirm_template_id" defaultValue={e?.confirm_template_id ?? ""} className={inputCls}><option value="">None</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.channel})</option>)}</select></div>
      <div><label className={labelCls}>Reminder message</label><select name="remind_template_id" defaultValue={e?.remind_template_id ?? ""} className={inputCls}><option value="">None</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.channel})</option>)}</select></div>
      <fieldset><legend className={labelCls}>Remind before</legend>
        <div className="flex flex-wrap gap-3">{HOURS.map(([h, l]) => <label key={h} className="flex items-center gap-1.5 text-[13px] text-cx-text"><input type="checkbox" name="remind_hours" value={h} defaultChecked={hrs.includes(h)} className="h-4 w-4 accent-cx-text" />{l}</label>)}</div>
      </fieldset>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={e ? e.is_open : true} className="h-4 w-4 accent-cx-text" /> Registration open</label>
      <p className="text-[12px] text-cx-muted sm:col-span-2">Messages can use {"{{event}}"}, {"{{event_time}}"} and {"{{event_place}}"}.</p>
    </div>
  );
}
