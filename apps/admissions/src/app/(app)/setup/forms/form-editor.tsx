import type { Programme } from "@/lib/leads";
import type { Question } from "@/lib/portal";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveForm } from "../../applications/actions";
import { Builder } from "./builder";

export type FormRow = { id: number; name: string; programme_ids: number[]; instructions: string | null; fields: Question[]; documents: { kind: string; label: string; required?: boolean }[];
  fee: number | null; opens_on: string | null; closes_on: string | null; is_open: boolean };

// `page`: the edit page, where the two halves are two sections side by side; without it (the side sheet) they follow each other.
export function FormEditor({ f, programmes, page }: { f?: FormRow; programmes: Programme[]; page?: boolean }) {
  const box = page ? "edge min-w-0 rounded-xl bg-cx-card p-5" : "min-w-0";
  const head = "mb-3 text-[16px] font-semibold tracking-[-0.01em]";
  return (
    <ActionForm action={saveForm} className="space-y-4">
      {f && <input type="hidden" name="id" value={f.id} />}
      <div className={page ? "grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : "space-y-6"}>
        <div className={box}>
          <h2 className={head}>Form</h2>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><label htmlFor="fname" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="fname" name="name" required maxLength={120} defaultValue={f?.name ?? ""} placeholder="Undergraduate admission 2027" className={inputCls} /></div>
              <div><label htmlFor="fopen" className={labelCls}>Opens</label><input id="fopen" name="opens_on" type="date" defaultValue={f?.opens_on ?? ""} className={inputCls} /></div>
              <div><label htmlFor="fclose" className={labelCls}>Closes</label><input id="fclose" name="closes_on" type="date" defaultValue={f?.closes_on ?? ""} className={inputCls} /></div>
              <div className="col-span-2"><label htmlFor="ffee" className={labelCls}>Application fee (₹)</label><input id="ffee" name="fee" type="number" min={0} max={100000} defaultValue={f?.fee ?? ""} placeholder="Each programme's own" className={inputCls} /></div>
              <label className="col-span-2 flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={f?.is_open ?? false} className="h-4 w-4 accent-[#2b4fd8]" /> Open on the portal</label>
              <div className="col-span-2"><label htmlFor="finstr" className={labelCls}>Instructions for applicants</label><textarea id="finstr" name="instructions" rows={3} maxLength={3000} defaultValue={f?.instructions ?? ""} className={inputCls} /></div>
            </div>
            <fieldset><legend className={labelCls}>Programmes (none ticked: all open ones)</legend>
              <div className="space-y-1.5">{programmes.map((p) => <label key={p.id} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="programme_ids" value={p.id} defaultChecked={f?.programme_ids.includes(p.id)} className="h-4 w-4 accent-[#2b4fd8]" />{p.name} ({p.code}){p.is_open ? "" : ", closed"}</label>)}</div>
            </fieldset>
          </div>
        </div>
        <div className={box}>
          <h2 className={head}>Questions and documents</h2>
          <details className="mb-4 rounded-md bg-[#f2f5ff] px-3 py-2 text-[12.5px] leading-5 text-cx-text-2">
            <summary className="cursor-pointer font-medium text-cx-link">What every form already asks</summary>
            <p className="mt-1.5">Name, date of birth, gender, mobile, email, category, PwD, domicile, address, parent, last exam with board and marks (or result awaited), entrance exam and score, three programme choices, hostel and transport, and the declaration with your consent wording.</p>
          </details>
          <Builder fields={f?.fields ?? []} documents={f?.documents ?? []} />
        </div>
      </div>
      <Submit className={btnPrimary} pending="Saving">{f ? "Save form" : "Create form"}</Submit>
    </ActionForm>
  );
}
