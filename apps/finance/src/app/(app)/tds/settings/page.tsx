import { redirect } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { taxProfile, DEDUCTOR_TYPES } from "@/lib/tax";
import { STATES } from "@/lib/format";
import { PageHeader, Section, labelCls, inputCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTdsProfile } from "@/app/(app)/tax-actions";

export const metadata = { title: "TDS settings" };

export default async function Page() {
  const ctx = await requireBooks();
  if (!ctx.hasAny(["owner", "finance_head"])) redirect("/tds");   // tax settings are for the owner and Finance Heads
  const p = await taxProfile(ctx);
  const admin = ctx.isAdmin;
  const v = (k: string) => (p?.[k] != null ? String(p[k]) : "");
  const f = (k: string, label: string, extra: { max?: number; pat?: string; type?: string } = {}) => (
    <div key={k}><label htmlFor={k} className={labelCls}>{label}</label><input id={k} name={k} defaultValue={v(k)} disabled={!admin} maxLength={extra.max} pattern={extra.pat} type={extra.type ?? "text"} className={inputCls} /></div>
  );
  const st = (k: string) => <div key={k}><label htmlFor={k} className={labelCls}>State</label><select id={k} name={k} defaultValue={v(k)} disabled={!admin} className={inputCls}><option value="">Same as the books</option>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>;
  return (
    <div>
      <PageHeader title="TDS settings" sub="These details go into the header of the quarterly return (Form 140). Names and address lines are limited to the lengths the return allows." />
      <ActionForm action={saveTdsProfile} className="space-y-6">
        <Section title="Deductor (your institution)">
          <div className="grid gap-4 sm:grid-cols-3">
            {f("tan", "TAN", { max: 10, pat: "[A-Za-z]{4}[0-9]{5}[A-Za-z]" })}{f("pan", "PAN", { max: 10, pat: "[A-Za-z]{5}[0-9]{4}[A-Za-z]" })}
            <div><label htmlFor="deductor_type" className={labelCls}>Type</label><select id="deductor_type" name="deductor_type" defaultValue={v("deductor_type")} disabled={!admin} className={inputCls}><option value="">Choose</option>{DEDUCTOR_TYPES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>
            {f("deductor_name", "Name as on the TAN record", { max: 75 })}{f("ain", "AIN (government deductors only)", { max: 7, pat: "[0-9]{7}" })}<div />
            {f("d_addr1", "Address: flat, door, block (25 characters)", { max: 25 })}{f("d_addr2", "Road or street", { max: 25 })}{f("d_addr3", "Area or locality", { max: 25 })}
            {f("d_district", "District", { max: 25 })}{st("d_state")}{f("d_pin", "PIN code", { max: 6, pat: "[0-9]{6}" })}
            {f("d_email", "Email", { type: "email" })}{f("d_phone", "Phone (10 digits)", { max: 10, pat: "[0-9]{10}" })}
          </div>
        </Section>
        <Section title="Person responsible for deducting tax">
          <div className="grid gap-4 sm:grid-cols-3">
            {f("r_name", "Name", { max: 75 })}{f("r_designation", "Designation", { max: 20 })}{f("r_pan", "PAN", { max: 10, pat: "[A-Za-z]{5}[0-9]{4}[A-Za-z]" })}
            {f("r_addr1", "Address: flat, door, block", { max: 25 })}{f("r_addr2", "Road or street", { max: 25 })}{f("r_addr3", "Area or locality", { max: 25 })}
            {f("r_district", "District", { max: 25 })}{st("r_state")}{f("r_pin", "PIN code", { max: 6, pat: "[0-9]{6}" })}
            {f("r_email", "Email", { type: "email" })}{f("r_phone", "Phone (10 digits)", { max: 10, pat: "[0-9]{10}" })}
          </div>
        </Section>
        {admin && <Submit className={btnPrimary}>Save</Submit>}
      </ActionForm>
    </div>
  );
}
