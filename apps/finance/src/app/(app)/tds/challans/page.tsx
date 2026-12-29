import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, labelCls, inputCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordChallan, cancelChallan } from "@/app/(app)/tax-actions";

export const metadata = { title: "TDS paid to government" };

export default async function Page() {
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const [{ data: challans }, { data: open }, { data: banks }] = await Promise.all([
    l.from("tds_challan").select("id, bsr_code, serial_no, deposit_date, tax, interest, fee, other, status").eq("org_id", org.id).order("deposit_date", { ascending: false }).limit(100),
    l.from("tds_deduction").select("id, credit_date, tds_amount, section_code, party:party!tds_deduction_org_id_party_id_fkey(name)").eq("org_id", org.id).eq("status", "deducted").is("challan_id", null).gt("tds_amount", 0).order("credit_date").limit(300),
    db.from("account").select("id, code, name").eq("org_id", org.id).eq("active", true).eq("is_group", false).in("account_type", ["bank", "cash"]).order("code"),
  ]);
  type Open = { id: number; credit_date: string; tds_amount: number; section_code: string; party: { name: string } | null };
  const due = (open ?? []) as Open[];
  return (
    <div className="space-y-6">
      <PageHeader title="TDS paid to government" sub="Tax you have paid to the government. Pay it on the income-tax portal or at your bank, then record the BSR code and serial number from the challan here." />
      <Section title="Tax waiting to be deposited" desc="Tax deducted is due by the 7th of the next month (30 April for March)." flush>
        {due.length ? <p className="px-5 py-3 text-[13.5px] text-cx-text-2">{due.length} deduction(s), ₹{amt(due.reduce((s, d) => s + Number(d.tds_amount), 0))} in all.</p> : <Empty>Nothing waiting.</Empty>}
      </Section>
      {canWrite && due.length > 0 && (
        <Section title="Save a government payment">
          <ActionForm action={recordChallan} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div><label htmlFor="bsr_code" className={labelCls}>BSR code (7 digits)</label><input id="bsr_code" name="bsr_code" required pattern="[0-9]{7}" inputMode="numeric" className={inputCls} /></div>
              <div><label htmlFor="serial_no" className={labelCls}>Challan serial number</label><input id="serial_no" name="serial_no" required pattern="[0-9]{1,5}" inputMode="numeric" className={inputCls} /></div>
              <div><label htmlFor="date" className={labelCls}>Date paid</label><input id="date" name="date" type="date" required defaultValue={todayIST()} className={inputCls} /></div>
              <div><label htmlFor="bank" className={labelCls}>Paid from</label><select id="bank" name="bank" required className={inputCls}>{(banks ?? []).map((b) => <option key={b.id} value={b.id}>{b.code} {b.name}</option>)}</select></div>
              <div><label htmlFor="tax" className={labelCls}>Tax (whole ₹)</label><input id="tax" name="tax" required inputMode="numeric" defaultValue={Math.ceil(due.reduce((x, d) => x + Number(d.tds_amount), 0))} className={`${inputCls} tabular-nums`} /></div>
              <div><label htmlFor="interest" className={labelCls}>Interest</label><input id="interest" name="interest" inputMode="numeric" defaultValue="0" className={`${inputCls} tabular-nums`} /></div>
              <div><label htmlFor="fee" className={labelCls}>Late filing fee</label><input id="fee" name="fee" inputMode="numeric" defaultValue="0" className={`${inputCls} tabular-nums`} /></div>
              <div><label htmlFor="other" className={labelCls}>Penalty or other</label><input id="other" name="other" inputMode="numeric" defaultValue="0" className={`${inputCls} tabular-nums`} /></div>
            </div>
            <fieldset className="rounded-md border border-cx-line p-3">
              <legend className="px-1 text-[13px] font-medium text-cx-text-2">The deductions this challan pays</legend>
              <div className="max-h-64 space-y-1 overflow-auto text-[13.5px]">
                {due.map((d) => <label key={d.id} className="flex items-center gap-2"><input type="checkbox" name="deduction" value={d.id} defaultChecked /> {fmtDate(d.credit_date)}, {d.party?.name}, {d.section_code}, ₹{amt(d.tds_amount)}</label>)}
              </div>
            </fieldset>
            <Submit className={btnPrimary}>Save government payment</Submit>
          </ActionForm>
        </Section>
      )}
      <Section title="Government payments saved" flush>
        {(challans ?? []).length ? (
          <Table head={[{ label: "Date" }, { label: "BSR code" }, { label: "Serial" }, { label: "Tax", right: true }, { label: "Interest and fee", right: true }, { label: "" }]}>
            {(challans ?? []).map((c: { id: number; bsr_code: string; serial_no: string; deposit_date: string; tax: number; interest: number; fee: number; other: number; status: string }) => (
              <tr key={c.id}>
                <td className={td}>{fmtDate(c.deposit_date)}{c.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}</td>
                <td className={td}>{c.bsr_code}</td><td className={td}>{c.serial_no}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(c.tax)}</td><td className={`${td} text-right tabular-nums`}>{amt(Number(c.interest) + Number(c.fee) + Number(c.other), true)}</td>
                <td className={`${td} text-right`}>{canWrite && c.status === "active" && <ActionForm action={cancelChallan}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet}>Cancel</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No challans yet.</Empty>}
      </Section>
    </div>
  );
}
