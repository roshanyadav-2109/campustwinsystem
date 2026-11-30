import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayView, canManagePay } from "@/lib/payroll";
import { PageHeader, Section, Empty, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveIds } from "../actions";

export const metadata = { title: "Statutory details" };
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
  const manage = canManagePay(ctx);
  return (
    <div className="space-y-4">
      <PageHeader title="Statutory details" sub="UAN, ESI number, schemes that apply, and bank details on record (masked).">
        <Link href="/payroll" className={btnGhost}>Payroll</Link>
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((p) => (
              <li key={p.employee_id} className="px-5 py-3">
                <ActionForm action={saveIds} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="employee" value={p.employee_id} />
                  <div className="w-52 min-w-0">
                    <p className="truncate font-medium text-cx-text">{p.full_name}</p>
                    <p className="text-[12.5px] text-cx-faint">{p.code}{p.department ? `, ${p.department}` : ""}</p>
                  </div>
                  <div className="w-40 text-[12.5px] text-cx-muted">
                    <p>PAN: {p.pan_masked ?? <span className="text-cx-bad">missing</span>}</p>
                    <p>Bank: {p.bank_account_masked ? `${p.bank_account_masked}` : <span className="text-cx-bad">missing</span>}</p>
                  </div>
                  {manage ? (
                    <>
                      <input name="uan" defaultValue={p.uan ?? ""} placeholder="UAN" inputMode="numeric" maxLength={12} aria-label={`UAN of ${p.full_name}`} className={`${inputBase} w-36`} />
                      <input name="esi_ip" defaultValue={p.esi_ip ?? ""} placeholder="ESI number" inputMode="numeric" maxLength={17} aria-label={`ESI number of ${p.full_name}`} className={`${inputBase} w-36`} />
                      <div className="flex flex-wrap gap-x-3 text-[12.5px]">
                        {([["pf", "PF", p.pf_applicable], ["esi", "ESI", p.esi_applicable], ["pt", "PT", p.pt_applicable], ["gratuity", "Gratuity", p.gratuity_applicable]] as const).map(([k, l, v]) => (
                          <label key={k} className="flex items-center gap-1"><input type="checkbox" name={k} defaultChecked={v} />{l}</label>
                        ))}
                      </div>
                      <Submit className={btnGhost} pending="Saving">Save</Submit>
                    </>
                  ) : (
                    <p className="text-[13px] text-cx-text-2">UAN {p.uan ?? "none"}, ESI {p.esi_ip ?? "none"}, applies: {[p.pf_applicable && "PF", p.esi_applicable && "ESI", p.pt_applicable && "PT", p.gratuity_applicable && "Gratuity"].filter(Boolean).join(", ") || "none"}</p>
                  )}
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : <Empty>No employees yet.</Empty>}
      </Section>
    </div>
  );
}
