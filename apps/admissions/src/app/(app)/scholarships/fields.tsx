import { OPS, STANDARD_KEYS } from "@/lib/conditions";
import { inputCls, labelCls } from "@/components/ui";

export type Sch = { id: number; name: string; kind: string; about: string | null; award_kind: string; award_value: number; years: number; renewal: string | null; seats: number | null;
  budget: number | null; programme_ids: number[]; rules: { key: string; op: string; value?: string; label?: string }[]; docs: { label: string }[]; committee: string[];
  opens_on: string | null; closes_on: string | null; status: string };
export const KINDS: [string, string][] = [["merit", "Merit"], ["need", "Need (family income)"], ["category", "Category"], ["sports", "Sports"], ["sibling", "Sibling"],
  ["staff_ward", "Staff ward"], ["early_bird", "Early bird"], ["other", "Other"]];
export const STATUS: Record<string, string> = { draft: "Being made", open: "Open for applying", closed: "Closed" };

export function SchFields({ s, programmes, people, progLabel }: { s?: Sch; programmes: { id: number; name: string }[]; people: { user_id: string; name: string }[]; progLabel: string }) {
  const rules = [...(s?.rules ?? []), { key: "", op: "eq", value: "", label: "" }, { key: "", op: "eq", value: "", label: "" }].slice(0, 6);
  const docs = [...(s?.docs ?? []).map((d) => d.label), "", ""].slice(0, 5);
  return (
    <div className="space-y-3">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label className={labelCls}>Name *</label><input name="name" required maxLength={120} defaultValue={s?.name ?? ""} className={inputCls} /></div>
        <div><label className={labelCls}>Kind</label><select name="kind" defaultValue={s?.kind ?? "merit"} className={inputCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className={labelCls}>Award</label><select name="award_kind" defaultValue={s?.award_kind ?? "percent"} className={inputCls}><option value="percent">Percent of the fee</option><option value="amount">Fixed amount (Rs)</option></select></div>
        <div><label className={labelCls}>How much a year *</label><input name="award_value" inputMode="decimal" defaultValue={s?.award_value ?? ""} className={inputCls} /></div>
        <div><label className={labelCls}>For how many years</label><input name="years" type="number" min={1} max={6} defaultValue={s?.years ?? 1} className={inputCls} /></div>
        <div className="sm:col-span-2"><label className={labelCls}>To keep it next year (shown on the letter)</label><input name="renewal" maxLength={300} defaultValue={s?.renewal ?? ""} placeholder="75% marks and 75% attendance each year" className={inputCls} /></div>
        <div><label className={labelCls}>Status</label><select name="status" defaultValue={s?.status ?? "draft"} className={inputCls}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className={labelCls}>Places (blank: no limit)</label><input name="seats" type="number" min={1} defaultValue={s?.seats ?? ""} className={inputCls} /></div>
        <div><label className={labelCls}>Budget in Rs (fixed amounts, all years)</label><input name="budget" inputMode="numeric" defaultValue={s?.budget ?? ""} className={inputCls} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Opens</label><input name="opens_on" type="date" defaultValue={s?.opens_on ?? ""} className={inputCls} /></div>
          <div><label className={labelCls}>Closes</label><input name="closes_on" type="date" defaultValue={s?.closes_on ?? ""} className={inputCls} /></div>
        </div>
      </div>
      <div><label className={labelCls}>About (shown to applicants)</label><textarea name="about" rows={2} maxLength={2000} defaultValue={s?.about ?? ""} className={inputCls} /></div>
      <fieldset><legend className={labelCls}>For these {progLabel.toLowerCase()} (none ticked: all)</legend>
        <div className="flex flex-wrap gap-3">{programmes.map((p) => <label key={p.id} className="flex items-center gap-1.5 text-[13px] text-cx-text"><input type="checkbox" name="programme_ids" value={p.id} defaultChecked={s?.programme_ids.includes(p.id)} className="h-4 w-4 accent-cx-text" />{p.name}</label>)}</div>
      </fieldset>
      <div>
        <p className={labelCls}>Who may apply (all must be true; applicants see which they miss)</p>
        <div className="space-y-2">
          {rules.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr]">
              <select name="rule_key" defaultValue={r.key} aria-label="What" className={inputCls}><option value="">Not used</option>{STANDARD_KEYS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <select name="rule_op" defaultValue={r.op} aria-label="How" className={inputCls}>{OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input name="rule_value" defaultValue={r.value ?? ""} aria-label="Value" placeholder="value" className={inputCls} />
              <input name="rule_label" defaultValue={r.label ?? ""} aria-label="Shown as" placeholder="Shown as: Marks above 90%" className={inputCls} />
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className={labelCls}>Documents to upload</p>
        <div className="grid gap-2 sm:grid-cols-2">{docs.map((d, i) => <input key={i} name="doc_label" defaultValue={d} placeholder="Income certificate" aria-label="Document" className={inputCls} />)}</div>
      </div>
      <fieldset><legend className={labelCls}>Review committee (they vote; an admissions head decides)</legend>
        <div className="flex flex-wrap gap-3">{people.map((p) => <label key={p.user_id} className="flex items-center gap-1.5 text-[13px] text-cx-text"><input type="checkbox" name="committee" value={p.user_id} defaultChecked={s?.committee.includes(p.user_id)} className="h-4 w-4 accent-cx-text" />{p.name}</label>)}</div>
      </fieldset>
    </div>
  );
}
