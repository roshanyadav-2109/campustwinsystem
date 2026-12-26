import { DEFAULT_RATING_LABELS } from "@/lib/recruit";
import { STAFF_CATEGORIES } from "@/lib/people";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveCycle } from "./actions";

export function CycleForm({ c, forms = [] }: { forms?: { id: number; name: string }[]; c?: { id: number; name: string; period_start: string; period_end: string; scale_max: number; rating_labels: string[] | null; use_reviewer: boolean; calibrate: boolean; staff_category: string | null; form_id?: number | null } }) {
  const k = c ? String(c.id) : "new";
  return (
    <ActionForm action={saveCycle} className="space-y-3">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3"><label htmlFor={`cy-n-${k}`} className={labelCls}>Name</label><input id={`cy-n-${k}`} name="name" required maxLength={100} defaultValue={c?.name ?? ""} placeholder="For example, Appraisal 2026-27" className={inputCls} /></div>
        <div><label htmlFor={`cy-s-${k}`} className={labelCls}>Period from</label><input id={`cy-s-${k}`} name="period_start" type="date" required defaultValue={c?.period_start ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`cy-e-${k}`} className={labelCls}>to</label><input id={`cy-e-${k}`} name="period_end" type="date" required defaultValue={c?.period_end ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`cy-m-${k}`} className={labelCls}>Rating scale (top mark)</label><input id={`cy-m-${k}`} name="scale_max" type="number" min={3} max={10} defaultValue={c?.scale_max ?? 5} className={inputCls} /></div>
        <div><label htmlFor={`cy-c-${k}`} className={labelCls}>Staff</label>
          <select id={`cy-c-${k}`} name="staff_category" defaultValue={c?.staff_category ?? ""} className={inputCls}><option value="">Everyone</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor={`cy-f-${k}`} className={labelCls}>Appraisal form</label>
          <select id={`cy-f-${k}`} name="form_id" defaultValue={c?.form_id ?? ""} className={inputCls}><option value="">No standard items</option>{forms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="sm:col-span-3"><label htmlFor={`cy-l-${k}`} className={labelCls}>Rating labels, one per line, lowest first (optional)</label>
          <textarea id={`cy-l-${k}`} name="rating_labels" rows={5} defaultValue={(c?.rating_labels ?? DEFAULT_RATING_LABELS).join("\n")} className={`${inputCls} font-mono text-[13px]`} /></div>
      </div>
      <div className="flex flex-wrap gap-5">
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="use_reviewer" defaultChecked={c?.use_reviewer ?? false} className="h-4 w-4 rounded border-cx-line-strong" /> A second reviewer also rates</label>
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="calibrate" defaultChecked={c?.calibrate ?? true} className="h-4 w-4 rounded border-cx-line-strong" /> HR calibrates the final ratings</label>
      </div>
      <Submit className={c ? btnGhost : btnPrimary}>{c ? "Save cycle" : "Create cycle"}</Submit>
    </ActionForm>
  );
}

