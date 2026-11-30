import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { tyLabel } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, labelCls, inputCls, btnPrimary, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addReceivable, receivableAction } from "@/app/(app)/tax-actions";

export const metadata = { title: "TDS others deducted from us" };

type R = { id: number; deducted_on: string; amount: number; section: string | null; tax_year: number; quarter: number; deductor_tan: string | null; matched_26as: boolean; status: string; party: { name: string } | null };

export default async function Page() {
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const [{ data: rows }, { data: customers }, { data: invoices }] = await Promise.all([
    l.from("tds_receivable").select("id, deducted_on, amount, section, tax_year, quarter, deductor_tan, matched_26as, status, party:party!tds_receivable_org_id_party_id_fkey(name)").eq("org_id", org.id).order("deducted_on", { ascending: false }).limit(200),
    db.from("party").select("id, name").eq("org_id", org.id).eq("active", true).in("kind", ["customer", "both"]).order("name"),
    db.from("voucher").select("id, number, party_id, total").eq("org_id", org.id).eq("kind", "sales_invoice").eq("status", "posted").order("date", { ascending: false }).limit(300),
  ]);
  const list = (rows ?? []) as R[];
  const live = list.filter((r) => r.status === "active");
  return (
    <div className="space-y-6">
      <PageHeader title="TDS others deducted from us" sub="When a customer pays you less tax at source, record it here: it settles part of the invoice and sits as a tax asset until it shows in your Form 26AS or AIS and is used in your income-tax return." />
      <Section title="Recorded" desc={`Active total ₹${amt(live.reduce((s, r) => s + Number(r.amount), 0))}. Tick "In 26AS" when the amount appears there.`} flush>
        {list.length ? (
          <Table head={[{ label: "Customer" }, { label: "Date" }, { label: "Year" }, { label: "Section" }, { label: "Tax", right: true }, { label: "26AS" }, { label: "" }]}>
            {list.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.party?.name}{r.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}</td>
                <td className={td}>{fmtDate(r.deducted_on)}</td><td className={td}>{tyLabel(r.tax_year)} Q{r.quarter}</td><td className={td}>{r.section ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                <td className={td}>{r.status === "active" && (canWrite
                  ? <ActionForm action={receivableAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="op" value={r.matched_26as ? "unmatch" : "match"} /><Submit className={btnQuiet}>{r.matched_26as ? "Matched, undo" : "Mark matched"}</Submit></ActionForm>
                  : r.matched_26as ? <Status tone="ok">Matched</Status> : <Status tone="warn">Not matched</Status>)}</td>
                <td className={`${td} text-right`}>{canWrite && r.status === "active" && <ActionForm action={receivableAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="op" value="cancel" /><Submit className={btnQuiet}>Cancel</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing recorded.</Empty>}
      </Section>
      {canWrite && (
        <Section title="Record tax a customer deducted">
          <ActionForm action={addReceivable} className="grid gap-3 sm:grid-cols-3" reset>
            <div><label htmlFor="party_id" className={labelCls}>Customer</label><select id="party_id" name="party_id" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{(customers ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="invoice" className={labelCls}>Against invoice</label><select id="invoice" name="invoice" defaultValue="" className={inputCls}><option value="">None</option>{(invoices ?? []).map((i) => <option key={i.id} value={i.id}>{i.number} (₹{amt(i.total)})</option>)}</select></div>
            <div><label htmlFor="amount" className={labelCls}>Tax deducted (₹)</label><input id="amount" name="amount" required inputMode="decimal" className={`${inputCls} tabular-nums`} /></div>
            <div><label htmlFor="date" className={labelCls}>Date</label><input id="date" name="date" type="date" required defaultValue={todayIST()} className={inputCls} /></div>
            <div><label htmlFor="section" className={labelCls}>Section (as on their certificate)</label><input id="section" name="section" maxLength={40} className={inputCls} /></div>
            <div><label htmlFor="tan" className={labelCls}>Their TAN</label><input id="tan" name="tan" maxLength={10} className={inputCls} /></div>
            <div><label htmlFor="cert" className={labelCls}>Certificate number</label><input id="cert" name="cert" maxLength={40} className={inputCls} /></div>
            <div className="sm:col-span-2"><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={300} className={inputCls} /></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary}>Record</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
