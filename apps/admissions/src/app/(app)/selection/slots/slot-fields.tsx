import { SLOT_KINDS, type Slot } from "@/lib/selection";
import type { Person } from "@/lib/leads";
import { localInput } from "@/lib/leads";
import { inputCls, labelCls } from "@/components/ui";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const LINES = 8;

// The fields of a test, interview or group discussion. The scorecard lines are fixed rows; empty rows are ignored.
export function SlotFields({ s, programmes, people }: { s?: Slot; programmes: { id: number; name: string }[]; people: Person[] }) {
  const k = s ? `-${s.id}` : "";
  const crit = s?.criteria ?? [{ key: "overall", label: "Overall", max: 100 }];
  const rows = Array.from({ length: Math.max(LINES, crit.length + 2) }, (_, i) => crit[i] ?? null);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div><label htmlFor={`kind${k}`} className={labelCls}>Kind<Req /></label>
        <select id={`kind${k}`} name="kind" required defaultValue={s?.kind ?? "interview"} className={inputCls}>{SLOT_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`prog${k}`} className={labelCls}>Programme</label>
        <select id={`prog${k}`} name="programme_id" defaultValue={s?.programme_id ?? ""} className={inputCls}><option value="">Every programme</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div className="sm:col-span-2"><label htmlFor={`title${k}`} className={labelCls}>Name<Req /></label>
        <input id={`title${k}`} name="title" required maxLength={120} defaultValue={s?.title ?? ""} placeholder="MBA interviews, morning" className={inputCls} /></div>
      <div><label htmlFor={`st${k}`} className={labelCls}>Starts<Req /></label><input id={`st${k}`} name="starts_at" type="datetime-local" required defaultValue={localInput(s?.starts_at)} className={inputCls} /></div>
      <div><label htmlFor={`en${k}`} className={labelCls}>Ends</label><input id={`en${k}`} name="ends_at" type="datetime-local" defaultValue={localInput(s?.ends_at)} className={inputCls} /></div>
      <div><label htmlFor={`ve${k}`} className={labelCls}>Venue</label><input id={`ve${k}`} name="venue" maxLength={200} defaultValue={s?.venue ?? ""} placeholder="Seminar hall, block B" className={inputCls} /></div>
      <div><label htmlFor={`ol${k}`} className={labelCls}>Online link</label><input id={`ol${k}`} name="online_link" type="url" maxLength={400} defaultValue={s?.online_link ?? ""} placeholder="https://" className={inputCls} /></div>
      <div><label htmlFor={`cap${k}`} className={labelCls}>Places<Req /></label><input id={`cap${k}`} name="capacity" type="number" min={1} max={5000} required defaultValue={s?.capacity ?? 30} className={inputCls} /></div>
      <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={s?.is_open ?? true} className="h-4 w-4 accent-cx-text" /> Applicants may book this themselves</label>
      <fieldset className="sm:col-span-2">
        <legend className={labelCls}>Panel (the people who give marks)</legend>
        {people.length ? (
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-cx-line p-2 sm:grid-cols-2">
            {people.map((p) => (
              <label key={p.user_id} className="flex items-center gap-2 text-[13.5px] text-cx-text">
                <input type="checkbox" name="panel" value={p.user_id} defaultChecked={s?.panel.includes(p.user_id) ?? false} className="h-4 w-4 accent-cx-text" /> {p.name || p.email}
              </label>
            ))}
          </div>
        ) : <p className="text-[13px] text-cx-muted">No office people yet. Add them in Settings, Team.</p>}
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className={labelCls}>Scorecard lines (name and highest mark)</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {rows.map((c, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
              <input type="hidden" name="crit_key" value={c?.key ?? ""} />
              <input name="crit_label" aria-label={`Line ${i + 1} name`} maxLength={80} defaultValue={c?.label ?? ""} placeholder={i === 0 ? "Communication" : ""} className={inputCls} />
              <input name="crit_max" aria-label={`Line ${i + 1} highest mark`} type="number" min={1} max={1000} step="any" defaultValue={c?.max ?? ""} placeholder="Max" className={inputCls} />
            </div>
          ))}
        </div>
        <p className="mt-1 text-[12.5px] text-cx-muted">Leave the rest empty. With no lines, one line out of 100 is used.</p>
      </fieldset>
    </div>
  );
}
