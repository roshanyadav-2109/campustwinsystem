import type { Programme } from "@/lib/leads";
import type { Question } from "@/lib/portal";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveForm } from "../../applications/actions";
import { Builder } from "./builder";

export type FormRow = { id: number; name: string; programme_ids: number[]; instructions: string | null; fields: Question[]; documents: { kind: string; label: string; required?: boolean }[];
  fee: number | null; opens_on: string | null; closes_on: string | null; is_open: boolean };

export function FormEditor({ f, programmes }: { f?: FormRow; programmes: Programme[] }) {
  return (
    <ActionForm action={saveForm} className="space-y-4">
      {f && <input type="hidden" name="id" value={f.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor="fname" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="fname" name="name" required maxLength={120} defaultValue={f?.name ?? ""} placeholder="Undergraduate admission 2027" className={inputCls} /></div>
        <div><label htmlFor="fopen" className={labelCls}>Opens</label><input id="fopen" name="opens_on" type="date" defaultValue={f?.opens_on ?? ""} className={inputCls} /></div>
        <div><label htmlFor="fclose" className={labelCls}>Closes</label><input id="fclose" name="closes_on" type="date" defaultValue={f?.closes_on ?? ""} className={inputCls} /></div>
        <div><label htmlFor="ffee" className={labelCls}>Application fee (₹; empty = each programme&apos;s own)</label><input id="ffee" name="fee" type="number" min={0} max={100000} defaultValue={f?.fee ?? ""} className={inputCls} /></div>
        <label className="flex items-center gap-2 self-end pb-1.5 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={f?.is_open ?? false} className="h-4 w-4 accent-cx-text" /> Open on the portal</label>
        <div className="sm:col-span-2"><label htmlFor="finstr" className={labelCls}>Instructions for applicants</label><textarea id="finstr" name="instructions" rows={3} maxLength={3000} defaultValue={f?.instructions ?? ""} className={inputCls} /></div>
      </div>
      <fieldset><legend className={labelCls}>Programmes on this form (none ticked = every open programme)</legend>
        <div className="grid gap-1 sm:grid-cols-2">{programmes.map((p) => <label key={p.id} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="programme_ids" value={p.id} defaultChecked={f?.programme_ids.includes(p.id)} className="h-4 w-4 accent-cx-text" />{p.name} ({p.code}){p.is_open ? "" : ", closed"}</label>)}</div>
      </fieldset>
      <p className="rounded-md bg-cx-raised px-3 py-2 text-[12.5px] leading-5 text-cx-text-2">Every form already asks: name, date of birth, gender, mobile, email, category, PwD, domicile, address, parent, last exam with board and marks (or result awaited), entrance exam and score, three programme choices, hostel and transport interest, and the declaration with your consent wording.</p>
      <Builder fields={f?.fields ?? []} documents={f?.documents ?? []} />
      <Submit className={btnPrimary} pending="Saving">{f ? "Save form" : "Create form"}</Submit>
    </ActionForm>
  );
}
