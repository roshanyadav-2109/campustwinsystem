import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayView, canManagePay } from "@/lib/payroll";
import { PageHeader, Section, Empty, inputBase, btnGhost } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { ChangedRows } from "@/components/changed-rows";
import { savePeopleMany } from "../actions";
import { FREQ } from "@/lib/payroll";

const OPT = ["frequency", "currency", "fx", "esi_disability"];

export const metadata = { title: "Statutory details" };
type O = { employee_id: number; currency: string; frequency: string | null; effective_frequency: string; fx_override: number | null; esi_disability: boolean };
export const dynamic = "force-dynamic";

type P = {
  employee_id: number; code: string; full_name: string; department: string | null; uan: string | null; esi_ip: string | null; pan_masked: string | null;
  bank_name: string | null; bank_account_masked: string | null; ifsc_masked: string | null;
  pf_applicable: boolean; esi_applicable: boolean; pt_applicable: boolean; gratuity_applicable: boolean;
};

// The payroll role's own screen: UAN, ESI number, which schemes apply, and whether bank
// details are on record (masked). PAN and bank details are changed by HR or by the person
// (a change request), so whoever prepares pay cannot redirect it.
export default async function People() {
  const ctx = await requirePayView();
  const { data } = await loose(ctx.db).rpc("payroll_people", { p_org: ctx.org.id });
  const rows = (data ?? []) as P[];
  const { data: opt } = canManagePay(ctx) ? await loose(ctx.db).rpc("pay_options_list", { p_org: ctx.org.id }) : { data: [] };
  const options = new Map(((opt ?? []) as O[]).map((o) => [o.employee_id, o]));
  const manage = canManagePay(ctx);
  return (
    <div className="space-y-4">
      <PageHeader title="Statutory details" sub="UAN, ESI number, schemes and pay options for everyone: change any cells, then Save changes once. Bank details on record are masked.">
        <Link href="/payroll" className={btnGhost}>Payroll</Link>
      </PageHeader>
      <Section flush>
        {!rows.length ? <Empty>No employees yet.</Empty> : manage ? (
          // One form for everyone: change any cells, then one Save sends only the rows that changed.
          <ActionForm action={savePeopleMany}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-[13px]">
                <thead>
                  <tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted">
                    {["Employee", "PAN and bank", "UAN", "ESI number", "Schemes", "Pay frequency", "Currency", "Fixed rate", "ESI disability"].map((h) => (
                      <th key={h} scope="col" className="whitespace-nowrap px-2 py-2.5 font-medium first:pl-5 last:pr-5">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-cx-line">
                  {rows.map((p) => {
                    const o = options.get(p.employee_id);
                    const id = p.employee_id;
                    return (
                      <tr key={id} className="align-middle">
                        <td className="px-2 py-2 pl-5">
                          <input type="hidden" name={`n.${id}`} value={`${p.full_name} (${p.code})`} />
                          <p className="max-w-[200px] truncate font-medium text-cx-text">{p.full_name}</p>
                          <p className="text-[12px] text-cx-faint">{p.code}{p.department ? `, ${p.department}` : ""}</p>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-[12px] text-cx-muted">
                          <p>PAN: {p.pan_masked ?? <span className="text-cx-bad">missing</span>}</p>
                          <p>Bank: {p.bank_account_masked ?? <span className="text-cx-bad">missing</span>}</p>
                        </td>
                        <td className="px-2 py-2"><input name={`uan.${id}`} defaultValue={p.uan ?? ""} inputMode="numeric" maxLength={12} aria-label={`UAN of ${p.full_name}`} className={`${inputBase} w-32`} /></td>
                        <td className="px-2 py-2"><input name={`esi_ip.${id}`} defaultValue={p.esi_ip ?? ""} inputMode="numeric" maxLength={17} aria-label={`ESI number of ${p.full_name}`} className={`${inputBase} w-32`} /></td>
                        <td className="px-2 py-2">
                          <div className="flex gap-x-2.5 text-[12.5px]">
                            {([["pf", "PF", p.pf_applicable], ["esi", "ESI", p.esi_applicable], ["pt", "PT", p.pt_applicable], ["gratuity", "Gratuity", p.gratuity_applicable]] as const).map(([k, l, v]) => (
                              <label key={k} className="flex items-center gap-1"><input type="checkbox" name={`${k}.${id}`} defaultChecked={v} aria-label={`${l} for ${p.full_name}`} />{l}</label>
                            ))}
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <select name={`frequency.${id}`} defaultValue={o?.frequency ?? ""} aria-label={`Pay frequency of ${p.full_name}`} className={`${inputBase} w-40`}>
                            <option value="">Follow the structure{o ? ` (${FREQ[o.effective_frequency]?.toLowerCase() ?? o.effective_frequency})` : ""}</option>
                            {Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-2"><input name={`currency.${id}`} defaultValue={o?.currency ?? "INR"} maxLength={3} aria-label={`Pay currency of ${p.full_name}`} className={`${inputBase} w-16 uppercase`} /></td>
                        <td className="px-2 py-2"><input name={`fx.${id}`} defaultValue={o?.fx_override ?? ""} inputMode="decimal" placeholder="optional" aria-label={`Fixed rate for ${p.full_name}`} className={`${inputBase} w-24`} /></td>
                        <td className="px-2 py-2 pr-5 text-center"><input type="checkbox" name={`esi_disability.${id}`} defaultChecked={o?.esi_disability ?? false} aria-label={`${p.full_name} is a person with disability (ESI limit Rs 25,000)`} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="sticky bottom-[52px] flex flex-wrap lg:bottom-0 items-center justify-end gap-3 border-t border-cx-line bg-cx-card px-5 py-3">
              <p className="mr-auto text-[12.5px] text-cx-muted">ESI disability: a person with disability (ESI wage limit Rs 25,000).</p>
              <ChangedRows opt={OPT} label="Save changes" />
            </div>
          </ActionForm>
        ) : (
          <ul className="divide-y divide-cx-line">
            {rows.map((p) => (
              <li key={p.employee_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="w-52 min-w-0">
                  <p className="truncate font-medium text-cx-text">{p.full_name}</p>
                  <p className="text-[12.5px] text-cx-faint">{p.code}{p.department ? `, ${p.department}` : ""}</p>
                </div>
                <div className="w-40 text-[12.5px] text-cx-muted">
                  <p>PAN: {p.pan_masked ?? <span className="text-cx-bad">missing</span>}</p>
                  <p>Bank: {p.bank_account_masked ? `${p.bank_account_masked}` : <span className="text-cx-bad">missing</span>}</p>
                </div>
                <p className="text-[13px] text-cx-text-2">UAN {p.uan ?? "none"}, ESI {p.esi_ip ?? "none"}, applies: {[p.pf_applicable && "PF", p.esi_applicable && "ESI", p.pt_applicable && "PT", p.gratuity_applicable && "Gratuity"].filter(Boolean).join(", ") || "none"}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
