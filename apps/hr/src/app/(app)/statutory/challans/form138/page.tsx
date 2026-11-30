import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATES } from "@/lib/states";
import { DEDUCTOR_TYPES, QUARTERS, currentFy, fyLabel } from "@/lib/challan";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveDeductor, saveFiling } from "../actions";

export const metadata = { title: "Form 138 file" };
export const dynamic = "force-dynamic";

type D = Record<string, string | null | undefined>;
type Filing = { quarter: number; token_no: string; filed_on: string | null };

// Form 138: the quarterly return of tax deducted on salary, as the file the department's Return Preparation Utility imports.
export default async function Form138({ searchParams }: { searchParams: Promise<{ fy?: string; q?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r))) redirect("/home");
  const edit = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const fy = sp.fy && /^\d{4}-04-01$/.test(sp.fy) ? sp.fy : currentFy();
  const q = [1, 2, 3, 4].includes(Number(sp.q)) ? Number(sp.q) : 1;
  const db = loose(ctx.db);
  const [{ data: dd }, { data: qv }] = await Promise.all([
    db.rpc("get_tds_deductor", { p_org: ctx.org.id }),
    db.rpc("tds_quarter", { p_org: ctx.org.id, p_fy: fy, p_quarter: q }),
  ]);
  const v: D = dd ?? {};
  const filings = (qv?.filings ?? []) as Filing[];
  const prev = filings.find((f) => f.quarter === q - 1);
  const mine = filings.find((f) => f.quarter === q);
  const txt = (k: string, label: string, extra?: { max?: number; ph?: string }) => (
    <div key={k}><label className={labelCls} htmlFor={k}>{label}</label><input id={k} name={k} defaultValue={v[k] ?? ""} maxLength={extra?.max} placeholder={extra?.ph} className={inputCls} /></div>
  );
  const stateSel = (k: string, label: string) => (
    <div key={k}><label className={labelCls} htmlFor={k}>{label}</label>
      <select id={k} name={k} defaultValue={v[k] ?? ""} className={inputCls}><option value="">Choose</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
  );
  return (
    <div className="max-w-[900px] space-y-6">
      <PageHeader title="Form 138 file" sub="Quarterly return of tax deducted on salary, for the Return Preparation Utility">
        <Link href="/statutory/challans" className={btnGhost}>Challans</Link>
      </PageHeader>

      <Section title="Make the file" desc="Made from the tax deducted in approved payroll runs and the TDS challans you recorded. Every download is logged and includes PANs.">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="fy" className={labelCls}>Year starting</label><input id="fy" name="fy" type="date" defaultValue={fy} className={inputCls} /></div>
          <div><label htmlFor="q" className={labelCls}>Quarter</label>
            <select id="q" name="q" defaultValue={String(q)} className={inputCls}>{QUARTERS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></div>
          <button className={btnGhost}>Show</button>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a href={`/api/statutory/form138?fy=${fy}&q=${q}&check=1`} target="_blank" rel="noreferrer" className={btnGhost}>Check this return</a>
          <a href={`/api/statutory/form138?fy=${fy}&q=${q}`} className={btnPrimary}>Download Form 138 file ({fyLabel(fy)} Q{q})</a>
          <a href={`/api/statutory/form138?fy=${fy}&q=${q}&draft=1`} className="text-[13px] text-cx-muted underline-offset-2 hover:underline">Download as a draft</a>
        </div>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-[13px] text-cx-muted">
          <li>Open the file in the Return Preparation Utility (RPU 1.2 or later) with the challan status file (.csi) from the TIN website, validate it, and upload the result from the e-filing portal.</li>
          <li>Quarters 1 to 3 follow the official Form 138 file format (version 1.1 of 22 July 2026). The fourth quarter&apos;s format is not published yet; use the Form 138 data on the Statutory page for it for now.</li>
          <li>Have a chartered accountant check the first file before filing.</li>
        </ul>
      </Section>

      <Section title="Earlier statements" desc="Each quarter's file quotes the 15-digit token number the department gave the earlier regular statement.">
        {q > 1 && <p className="mb-3 text-[13px] text-cx-text-2">This return quotes the token of quarter {q - 1}: {prev ? prev.token_no : "not recorded yet"}.</p>}
        <ActionForm action={saveFiling} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="fy" value={fy} /><input type="hidden" name="q" value={q} />
          <div><label className={labelCls} htmlFor="token">Token number of the statement for quarter {q}</label><input id="token" name="token" inputMode="numeric" maxLength={15} defaultValue={mine?.token_no ?? ""} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="filed_on">Filed on</label><input id="filed_on" name="filed_on" type="date" defaultValue={mine?.filed_on ?? ""} className={inputCls} /></div>
          <Submit className={btnGhost} pending="Saving">Save</Submit>
        </ActionForm>
        <p className="mt-2 text-[12.5px] text-cx-muted">Leave the token empty to forget it.</p>
      </Section>

      <Section title="Deductor and responsible person" desc="Printed in the batch header of the return. The name, TAN and PAN of the organisation come from the Statutory page.">
        <ActionForm action={saveDeductor} className="space-y-4">
          <fieldset disabled={!edit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className={labelCls} htmlFor="deductor_type">Kind of deductor</label>
                <select id="deductor_type" name="deductor_type" defaultValue={v.deductor_type ?? ""} className={inputCls}><option value="">Choose</option>{DEDUCTOR_TYPES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></div>
              {txt("gstin", "GSTIN (optional)", { max: 15 })}
              {txt("addr1", "Address line 1 (flat, door, block)", { max: 25 })}{txt("addr2", "Address line 2 (post office)", { max: 25 })}
              {txt("addr3", "Address line 3 (road, street)", { max: 25 })}{txt("addr4", "Address line 4 (area)", { max: 25 })}
              {txt("addr5", "Address line 5 (district)", { max: 25 })}{stateSel("state", "State")}
              {txt("pincode", "PIN code", { max: 6 })}{txt("email", "E-mail")}{txt("phone", "Telephone (10 digits, no country code)", { max: 10 })}
            </div>
            <h3 className="text-[13.5px] font-medium">Person responsible for deducting tax</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {txt("resp_name", "Name", { max: 75 })}{txt("resp_designation", "Designation (up to 20 letters)", { max: 20 })}
              {txt("resp_pan", "PAN", { max: 10 })}{txt("resp_addr1", "Address line 1", { max: 25 })}{txt("resp_addr2", "Address line 2", { max: 25 })}
              {stateSel("resp_state", "State")}{txt("resp_pincode", "PIN code", { max: 6 })}{txt("resp_email", "E-mail")}{txt("resp_phone", "Telephone (10 digits)", { max: 10 })}
            </div>
            {edit && <Submit className={btnPrimary} pending="Saving">Save</Submit>}
          </fieldset>
        </ActionForm>
      </Section>
    </div>
  );
}
