import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveAsset } from "@/app/(app)/assets/actions";
import { ASSET_STATUS } from "@/lib/facilities/labels";
import { OwnFields, type OwnField } from "@/lib/facilities/own-fields";

export type AssetRow = { id: number; unit_id: number; facility_id: number | null; code: string; name: string; category: string | null; make: string | null; model: string | null;
  serial_no: string | null; purchase_date: string | null; purchase_value: number | null; supplier: string | null; invoice_no: string | null; warranty_to: string | null;
  amc_vendor: string | null; amc_contact: string | null; amc_from: string | null; amc_to: string | null; amc_cost: number | null; amc_visits_per_year: number | null;
  status: string; assigned_staff_id: number | null; notes: string | null;
  sub_category: string | null; insurer: string | null; policy_no: string | null; insured_to: string | null; extra?: Record<string, string> | null };

type Opt = { id: number; name: string };
const F = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) => <div><label htmlFor={id} className={labelCls}>{label}</label>{children}</div>;

// Add or change an asset: what it is, where it is, purchase, warranty and AMC.
export function AssetForm({ a, units, facilities, staff, fields = [] }: { a?: AssetRow; units: Opt[]; facilities: Opt[]; staff: Opt[]; fields?: OwnField[] }) {
  return (
    <ActionForm action={saveAsset} className="space-y-3" key={a?.id ?? "new"}>
      {a && <input type="hidden" name="id" value={a.id} />}
      <div className="grid grid-cols-[120px_1fr] gap-2">
        <F id="code" label="Tag / code"><input id="code" name="code" required maxLength={40} defaultValue={a?.code} className={inputCls} placeholder="AC-014" /></F>
        <F id="name" label="Name"><input id="name" name="name" required maxLength={160} defaultValue={a?.name} className={inputCls} placeholder="Split AC 1.5 t" /></F>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <F id="category" label="Category"><input id="category" name="category" maxLength={60} defaultValue={a?.category ?? ""} className={inputCls} placeholder="AC, projector, generator" /></F>
        <F id="sub_category" label="Sub-category (optional)"><input id="sub_category" name="sub_category" maxLength={60} defaultValue={a?.sub_category ?? ""} className={inputCls} /></F>
        <F id="status" label="Status"><select id="status" name="status" defaultValue={a?.status ?? "in_use"} className={inputCls}>{ASSET_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
      </div>
      {fields.length > 0 && <OwnFields fields={fields} category={a?.category ?? ""} values={a?.extra ?? {}} />}
      <F id="unit" label="Registered in"><select id="unit" name="unit" required defaultValue={a?.unit_id ?? units[0]?.id} className={inputCls}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>
      <F id="facility" label="Room (optional)"><select id="facility" name="facility" defaultValue={a?.facility_id ?? ""} className={inputCls}><option value="">None</option>{facilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
      <div className="grid grid-cols-3 gap-2">
        <F id="make" label="Make"><input id="make" name="make" maxLength={80} defaultValue={a?.make ?? ""} className={inputCls} /></F>
        <F id="model" label="Model"><input id="model" name="model" maxLength={80} defaultValue={a?.model ?? ""} className={inputCls} /></F>
        <F id="serial_no" label="Serial no."><input id="serial_no" name="serial_no" maxLength={80} defaultValue={a?.serial_no ?? ""} className={inputCls} /></F>
      </div>
      <p className="pt-1 text-[12.5px] font-medium text-cx-text">Purchase and warranty</p>
      <div className="grid grid-cols-2 gap-2">
        <F id="purchase_date" label="Bought on"><input id="purchase_date" name="purchase_date" type="date" defaultValue={a?.purchase_date ?? ""} className={inputCls} /></F>
        <F id="purchase_value" label="Cost (₹)"><input id="purchase_value" name="purchase_value" inputMode="decimal" defaultValue={a?.purchase_value ?? ""} className={inputCls} /></F>
        <F id="supplier" label="Supplier"><input id="supplier" name="supplier" maxLength={160} defaultValue={a?.supplier ?? ""} className={inputCls} /></F>
        <F id="invoice_no" label="Invoice no."><input id="invoice_no" name="invoice_no" maxLength={60} defaultValue={a?.invoice_no ?? ""} className={inputCls} /></F>
        <F id="warranty_to" label="Warranty until"><input id="warranty_to" name="warranty_to" type="date" defaultValue={a?.warranty_to ?? ""} className={inputCls} /></F>
      </div>
      <p className="pt-1 text-[12.5px] font-medium text-cx-text">Annual maintenance contract (AMC)</p>
      <div className="grid grid-cols-2 gap-2">
        <F id="amc_vendor" label="AMC vendor"><input id="amc_vendor" name="amc_vendor" maxLength={160} defaultValue={a?.amc_vendor ?? ""} className={inputCls} /></F>
        <F id="amc_contact" label="Contact"><input id="amc_contact" name="amc_contact" maxLength={160} defaultValue={a?.amc_contact ?? ""} className={inputCls} placeholder="Name, phone" /></F>
        <F id="amc_from" label="From"><input id="amc_from" name="amc_from" type="date" defaultValue={a?.amc_from ?? ""} className={inputCls} /></F>
        <F id="amc_to" label="To"><input id="amc_to" name="amc_to" type="date" defaultValue={a?.amc_to ?? ""} className={inputCls} /></F>
        <F id="amc_cost" label="AMC cost (₹)"><input id="amc_cost" name="amc_cost" inputMode="decimal" defaultValue={a?.amc_cost ?? ""} className={inputCls} /></F>
        <F id="amc_visits" label="Visits a year"><input id="amc_visits" name="amc_visits" inputMode="numeric" defaultValue={a?.amc_visits_per_year ?? ""} className={inputCls} /></F>
      </div>
      <p className="pt-1 text-[12.5px] font-medium text-cx-text">Insurance</p>
      <div className="grid grid-cols-2 gap-2">
        <F id="insurer" label="Insurance company"><input id="insurer" name="insurer" maxLength={160} defaultValue={a?.insurer ?? ""} className={inputCls} /></F>
        <F id="policy_no" label="Policy number"><input id="policy_no" name="policy_no" maxLength={80} defaultValue={a?.policy_no ?? ""} className={inputCls} /></F>
        <F id="insured_to" label="Valid until"><input id="insured_to" name="insured_to" type="date" defaultValue={a?.insured_to ?? ""} className={inputCls} /></F>
      </div>
      <F id="assigned" label="Issued to (optional)"><select id="assigned" name="assigned" defaultValue={a?.assigned_staff_id ?? ""} className={inputCls}><option value="">Nobody</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></F>
      <F id="notes" label="Notes"><textarea id="notes" name="notes" rows={2} maxLength={1000} defaultValue={a?.notes ?? ""} className={inputCls} /></F>
      <Submit className={`${btnPrimary} w-full`} pending="Saving">{a ? "Save" : "Add asset"}</Submit>
    </ActionForm>
  );
}
