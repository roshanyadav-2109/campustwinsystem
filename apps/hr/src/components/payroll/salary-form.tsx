"use client";
import { useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { assignPay } from "@/app/(app)/payroll/actions";
import { BASIS, type Basis } from "@/lib/work-pay";

type Item = { id: number; name: string };
type Props = { people: { id: number; name: string; code: string }[]; structures: Item[]; scales: Item[]; components: { id: number; name: string; code: string }[]; chosen: number | null };

/** Set or change a salary: first how the person is paid, then only the boxes that this needs. */
export function SalaryForm({ people, structures, scales, components, chosen }: Props) {
  const [basis, setBasis] = useState<Basis>("month");
  return (
    <ActionForm action={assignPay} className="space-y-5">
      <div><label htmlFor="a-emp" className={labelCls}>Staff member</label>
        <select id="a-emp" name="employee" required defaultValue={chosen ?? ""} className={inputCls}><option value="">Choose</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
      <fieldset>
        <legend className={labelCls}>How they are paid<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
        <div className="grid grid-cols-2 gap-2.5">
          {BASIS.map(([k, name]) => (
            <label key={k} className="edge flex h-11 cursor-pointer items-center justify-center rounded-lg bg-white px-2 text-center text-[13.5px] transition-colors first:col-span-2 hover:bg-cx-hover has-[:checked]:bg-cx-main has-[:checked]:font-medium has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cx-main/50">
              <input type="radio" name="basis" value={k} checked={basis === k} onChange={() => setBasis(k)} className="sr-only" />{name}
            </label>
          ))}
        </div>
      </fieldset>
      {basis === "month" ? (
        <>
          <div><label htmlFor="a-st" className={labelCls}>How salary is made</label>
            <select id="a-st" name="structure" required className={inputCls}><option value="">Choose</option>{structures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label htmlFor="a-gross" className={labelCls}>Monthly, before cuts (₹)</label><input id="a-gross" name="gross" type="number" step="0.01" min="0" className={inputCls} /></div>
        </>
      ) : basis !== "varies" && (
        <div><label htmlFor="a-rate" className={labelCls}>Pay for one {basis} (₹)</label><input id="a-rate" name="rate" type="number" step="0.01" min="0.01" required className={inputCls} /></div>
      )}
      <div><label htmlFor="a-from" className={labelCls}>From</label><input id="a-from" name="from" type="date" required className={inputCls} /></div>
      {basis === "month" && (
        <details className="text-[13.5px]">
          <summary className="cursor-pointer font-medium text-cx-link">Pay scale and other amounts</summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="col-span-2"><label htmlFor="a-scale" className={labelCls}>Pay scale (aided)</label>
              <select id="a-scale" name="scale" className={inputCls}><option value="">None</option>{scales.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label htmlFor="a-level" className={labelCls}>Level</label><input id="a-level" name="level" type="number" min="1" className={inputCls} /></div>
            <div><label htmlFor="a-cell" className={labelCls}>Cell</label><input id="a-cell" name="cell" type="number" min="1" className={inputCls} /></div>
            <div className="col-span-2"><label htmlFor="a-ctc" className={labelCls}>Yearly cost to employer, CTC</label><input id="a-ctc" name="ctc" type="number" step="0.01" min="0" className={inputCls} /></div>
            {[0, 1, 2].map((i) => (
              <div key={i} className="contents">
                <select name="ov_component" aria-label={`Own amount ${i + 1} component`} className={inputCls} defaultValue=""><option value="">{i === 0 ? "Different amount for" : "Another part"}</option>{components.map((c) => <option key={c.id} value={c.id}>{c.code}, {c.name}</option>)}</select>
                <input name="ov_amount" type="number" step="0.01" min="0" placeholder="Amount" aria-label={`Own amount ${i + 1}`} className={inputCls} />
              </div>
            ))}
          </div>
        </details>
      )}
      <div><label htmlFor="a-note" className={labelCls}>Note</label><input id="a-note" name="note" maxLength={300} className={inputCls} /></div>
      <Submit className={`${btnPrimary} w-full`} pending="Saving">Save</Submit>
    </ActionForm>
  );
}
