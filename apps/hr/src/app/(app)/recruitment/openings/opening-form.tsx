import { EMPLOYMENT_TYPES } from "@/lib/format";
import { POST_TYPES, STAFF_CATEGORIES } from "@/lib/people";
import type { Opt } from "@/lib/lookups";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveOpening } from "../actions";

type Lk = { departments: Opt[]; designations: Opt[]; locations: Opt[] };
export type OpeningRow = {
  id: number; requisition_id: number | null; title: string; department_id: number | null; designation_id: number | null; location_id: number | null;
  employment_type: string; staff_category: string | null; post_type: string | null; description: string | null; requirements: string | null;
  positions: number; closes_on: string | null; is_public: boolean;
};

export function OpeningForm({ lk, reqs, o }: { lk: Lk; reqs: { id: number; title: string; positions: number }[]; o?: OpeningRow }) {
  const k = o ? String(o.id) : "new";
  return (
    <ActionForm action={saveOpening} className="space-y-3">
      {o && <input type="hidden" name="id" value={o.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label htmlFor={`t-${k}`} className={labelCls}>Post</label><input id={`t-${k}`} name="title" required maxLength={150} defaultValue={o?.title ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`r-${k}`} className={labelCls}>From requisition</label>
          <select id={`r-${k}`} name="requisition_id" defaultValue={o?.requisition_id ?? ""} className={inputCls}>
            <option value="">None</option>{reqs.map((r) => <option key={r.id} value={r.id}>{r.title} × {r.positions}</option>)}
          </select></div>
        <div><label htmlFor={`d-${k}`} className={labelCls}>Department</label>
          <select id={`d-${k}`} name="department_id" defaultValue={o?.department_id ?? ""} className={inputCls}><option value="">Any</option>{lk.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label htmlFor={`g-${k}`} className={labelCls}>Designation</label>
          <select id={`g-${k}`} name="designation_id" defaultValue={o?.designation_id ?? ""} className={inputCls}><option value="">Any</option>{lk.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label htmlFor={`l-${k}`} className={labelCls}>Location</label>
          <select id={`l-${k}`} name="location_id" defaultValue={o?.location_id ?? ""} className={inputCls}><option value="">Any</option>{lk.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label htmlFor={`e-${k}`} className={labelCls}>Type</label>
          <select required id={`e-${k}`} name="employment_type" defaultValue={o?.employment_type ?? "permanent"} className={inputCls}>{EMPLOYMENT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor={`c-${k}`} className={labelCls}>Category</label>
          <select id={`c-${k}`} name="staff_category" defaultValue={o?.staff_category ?? ""} className={inputCls}><option value="">Not set</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor={`p-${k}`} className={labelCls}>Post type</label>
          <select id={`p-${k}`} name="post_type" defaultValue={o?.post_type ?? ""} className={inputCls}><option value="">Not set</option>{POST_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor={`n-${k}`} className={labelCls}>Positions</label><input id={`n-${k}`} name="positions" type="number" min={1} max={500} defaultValue={o?.positions ?? 1} className={inputCls} /></div>
        <div><label htmlFor={`x-${k}`} className={labelCls}>Apply by</label><input id={`x-${k}`} name="closes_on" type="date" defaultValue={o?.closes_on ?? ""} className={inputCls} /></div>
      </div>
      <div><label htmlFor={`ds-${k}`} className={labelCls}>About the post</label><textarea id={`ds-${k}`} name="description" rows={5} maxLength={8000} defaultValue={o?.description ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`rq-${k}`} className={labelCls}>What you look for</label><textarea id={`rq-${k}`} name="requirements" rows={4} maxLength={4000} defaultValue={o?.requirements ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_public" defaultChecked={o?.is_public ?? true} className="h-4 w-4 rounded border-cx-line-strong" /> Show on the public careers page</label>
      <Submit className={btnPrimary}>{o ? "Save opening" : "Create opening"}</Submit>
    </ActionForm>
  );
}
