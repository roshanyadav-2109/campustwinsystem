import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATES } from "@/lib/states";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveStatSetting, saveRegistration } from "./actions";

export const metadata = { title: "Statutory" };
export const dynamic = "force-dynamic";

type Setting = {
  legal_name: string | null; address: string | null; tan: string | null; employer_pan: string | null; pf_code: string | null; esi_code: string | null;
  signatory_name: string | null; signatory_title: string | null; apply_wage_rule: boolean; bonus_min_wage: number | null; bonus_min_wage_note: string | null;
};
type Reg = { id: number; kind: string; state: string; number: string };

function lastMonth() {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
function fyStart() {
  const d = new Date();
  return `${d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1}-04-01`;
}

export default async function Statutory() {
  const ctx = await getCtx();
  const may = ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r));
  if (!may) redirect("/home");
  const edit = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const db = loose(ctx.db);
  const [{ data: s }, { data: regs }] = await Promise.all([
    db.from("stat_setting").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("stat_registration").select("id, kind, state, number").eq("org_id", ctx.org.id).order("kind").order("state"),
  ]);
  const v: Setting = s ?? { legal_name: null, address: null, tan: null, employer_pan: null, pf_code: null, esi_code: null, signatory_name: null, signatory_title: null, apply_wage_rule: true, bonus_min_wage: null, bonus_min_wage_note: null };
  const month = lastMonth();
  const fy = fyStart();
  const dl = "inline-flex h-8 items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised";
  return (
    <div className="max-w-[860px] space-y-6">
      <PageHeader title="Statutory" sub="Provident Fund, ESI, Professional Tax, Labour Welfare Fund and income tax on salary" />

      <Section title="Upload-ready files" desc="Made from approved payroll runs. Download, check, and upload to the portal yourself. Every download is logged.">
        <form method="get" action="/api/statutory/file" className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="month" className={labelCls}>Month</label>
            <input id="month" name="month" type="month" defaultValue={month} className={inputCls} />
          </div>
          <button name="kind" value="ecr" className={dl}>PF ECR file</button>
          <button name="kind" value="esi" className={dl}>ESI contribution sheet</button>
          <button name="kind" value="pt" className={dl}>Professional Tax list</button>
          <button name="kind" value="lwf" className={dl}>Labour Welfare list</button>
        </form>
        <form method="get" action="/api/statutory/file" className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="fy" className={labelCls}>Year starting</label>
            <input id="fy" name="fy" type="date" defaultValue={fy} className={inputCls} />
          </div>
          <div>
            <label htmlFor="q" className={labelCls}>Quarter</label>
            <select id="q" name="q" defaultValue="1" className={inputCls}>
              <option value="1">Q1 Apr to Jun (due 31 Jul)</option>
              <option value="2">Q2 Jul to Sep (due 31 Oct)</option>
              <option value="3">Q3 Oct to Dec (due 31 Jan)</option>
              <option value="4">Q4 Jan to Mar (due 31 May)</option>
            </select>
          </div>
          <button name="kind" value="form138" className={dl}>Form 138 data</button>
        </form>
        <form method="get" action="/print/form130" className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="emp" className={labelCls}>Employee code</label>
            <input id="emp" name="employee" required placeholder="for example E010" maxLength={40} className={inputCls} />
          </div>
          <div>
            <label htmlFor="fy130" className={labelCls}>Year starting</label>
            <input id="fy130" name="fy" type="date" defaultValue={fy} className={inputCls} />
          </div>
          <button className={dl}>Open Form 130</button>
          <button name="part" value="a" className={dl}>Form 130 with challan details (Part A)</button>
        </form>
        <p className="mt-3 text-[12.5px] text-cx-muted">Form 130 is the yearly tax certificate for one person; you can also open it from the Statutory tab of the employee record. PF and ESI files need the UAN and ESI number on the employee record.</p>
      </Section>

      <Section title="Organisation details" desc="Printed on Form 130 and the Form 138 data file.">
        <ActionForm action={saveStatSetting} className="space-y-4">
          <fieldset disabled={!edit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className={labelCls} htmlFor="legal_name">Legal name</label><input id="legal_name" name="legal_name" defaultValue={v.legal_name ?? ""} maxLength={200} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="address">Address</label><input id="address" name="address" defaultValue={v.address ?? ""} maxLength={400} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="tan">TAN</label><input id="tan" name="tan" defaultValue={v.tan ?? ""} maxLength={10} className={inputCls} placeholder="ABCD12345E" /></div>
              <div><label className={labelCls} htmlFor="employer_pan">PAN of the organisation</label><input id="employer_pan" name="employer_pan" defaultValue={v.employer_pan ?? ""} maxLength={10} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pf_code">PF establishment code</label><input id="pf_code" name="pf_code" defaultValue={v.pf_code ?? ""} maxLength={30} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="esi_code">ESI employer code (17 digits)</label><input id="esi_code" name="esi_code" defaultValue={v.esi_code ?? ""} maxLength={17} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="signatory_name">Person responsible for tax deduction</label><input id="signatory_name" name="signatory_name" defaultValue={v.signatory_name ?? ""} maxLength={120} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="signatory_title">Their designation</label><input id="signatory_title" name="signatory_title" defaultValue={v.signatory_title ?? ""} maxLength={120} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="bonus_min_wage">Minimum wage for bonus (per month)</label><input id="bonus_min_wage" name="bonus_min_wage" type="number" min={0} defaultValue={v.bonus_min_wage ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="bonus_min_wage_note">Which minimum wage this is</label><input id="bonus_min_wage_note" name="bonus_min_wage_note" defaultValue={v.bonus_min_wage_note ?? ""} maxLength={300} className={inputCls} /></div>
            </div>
            <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="apply_wage_rule" defaultChecked={v.apply_wage_rule} /> Apply the labour-code 50% wage rule (excluded pay above half of the total counts as wages)</label>
            {edit && <Submit className={btnPrimary} pending="Saving">Save</Submit>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section title="Registrations by state" desc="Professional Tax and Labour Welfare Fund registration numbers; printed on the lists.">
        <ul className="mb-3 divide-y divide-cx-line text-[13.5px]">
          {((regs ?? []) as Reg[]).map((r) => (
            <li key={r.id} className="flex justify-between py-1.5"><span>{r.kind === "pt" ? "Professional Tax" : "Labour Welfare Fund"} · {r.state}</span><span className="text-cx-text-2">{r.number}</span></li>
          ))}
          {!regs?.length && <li className="py-1.5 text-cx-muted">None added yet.</li>}
        </ul>
        {edit && (
          <ActionForm action={saveRegistration} className="flex flex-wrap items-end gap-3" reset>
            <div><label className={labelCls} htmlFor="kind">For</label>
              <select id="kind" name="kind" className={inputCls} defaultValue="pt"><option value="pt">Professional Tax</option><option value="lwf">Labour Welfare Fund</option></select></div>
            <div><label className={labelCls} htmlFor="state">State</label>
              <select id="state" name="state" className={inputCls} defaultValue=""><option value="" disabled>Choose</option>{STATES.map((st) => <option key={st}>{st}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="number">Number</label><input id="number" name="number" className={inputCls} maxLength={40} /></div>
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
        )}
      </Section>
    </div>
  );
}
