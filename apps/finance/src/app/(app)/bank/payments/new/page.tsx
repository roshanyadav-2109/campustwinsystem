import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { SelectAll } from "@/components/select-all";
import { createBatch } from "../../actions";

export const metadata = { title: "New bank payment file" };
type Bill = { id: number; number: string | null; date: string; due_date: string | null; party_id: number; party: string; total: number; outstanding: number; has_bank: boolean; bank_changed: boolean; in_batch: boolean };

export default async function Page() {
  const ctx = await bankCtx("manage");
  const l = loose(ctx.db);
  const [{ data: accts }, { data: bills, error }] = await Promise.all([
    l.from("bank_account").select("id, label, pay_format").eq("org_id", ctx.org.id).eq("active", true).order("label"),
    l.rpc("bank_open_bills", { p_org: ctx.org.id, p_limit: 300 }),
  ]);
  const as = (accts ?? []) as { id: number; label: string; pay_format: string }[];
  const bs = (bills ?? []) as Bill[];
  if (!as.length) return <div><PageHeader title="New bank payment file" /><Empty>Add a bank account first.</Empty></div>;
  const today = todayIST();
  return (
    <div>
      <PageHeader title="New bank payment file" sub="Tick the supplier bills to pay. Suppliers need bank details; bills already in an open batch cannot be picked again." />
      <ActionForm action={createBatch} id="new-batch">
        <div className="mb-4 grid max-w-3xl gap-3 md:grid-cols-3">
          <div><label className={labelCls} htmlFor="n-t">Name of the batch</label><input id="n-t" name="title" className={inputCls} defaultValue={`Vendor payments ${today}`} /></div>
          <div><label className={labelCls} htmlFor="n-b">Pay from</label><select required id="n-b" name="bank" className={inputCls}>{as.map((a) => <option key={a.id} value={a.id}>{a.label} ({a.pay_format.toUpperCase()} layout)</option>)}</select></div>
          <div><label className={labelCls} htmlFor="n-d">Payment date</label><input id="n-d" name="value_date" type="date" defaultValue={today} className={inputCls} required /></div>
        </div>
        <Section flush right={bs.some((b) => b.has_bank && !b.in_batch) ? <SelectAll form="new-batch" name="bill" label="Tick every bill that can be paid" /> : undefined}>
          {error ? <Empty>{error.message}</Empty> : bs.length ? (
            <Table head={[{ label: "" }, { label: "Bill" }, { label: "Supplier" }, { label: "Due" }, { label: "Still to pay", right: true }, { label: "Pay now", right: true }]}>
              {bs.map((b) => {
                const ok = b.has_bank && !b.in_batch;
                return (
                  <tr key={b.id} className={ok ? "" : "opacity-70"}>
                    <td className={td}><input type="checkbox" name="bill" value={`${b.id}:${b.party_id}`} disabled={!ok} aria-label={`Pay bill ${b.number}`} /></td>
                    <td className={td}><Link href={`/v/${b.id}`} className={linkCls}>{b.number}</Link> <span className="text-cx-faint">{fmtDate(b.date)}</span></td>
                    <td className={td}>{b.party}{!b.has_bank && <span className="block text-[12px] text-cx-bad">No bank details. <Link href="/bank/vendors" className={linkCls}>Add them</Link></span>}
                      {b.bank_changed && <span className="block text-[12px] text-cx-warn">Bank details changed in the last 14 days</span>}
                      {b.in_batch && <span className="block text-[12px] text-cx-muted">Already in an open batch</span>}</td>
                    <td className={td}>{b.due_date ? fmtDate(b.due_date) : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(b.outstanding)}</td>
                    <td className={`${td} text-right`}><input name={`amt_${b.id}`} defaultValue={b.outstanding.toFixed(2)} inputMode="decimal" aria-label={`Amount for ${b.number}`} className={`${inputBase} w-28 text-right`} disabled={!ok} /></td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No recorded bill is waiting for payment.</Empty>}
        </Section>
        <div className="mt-3"><Submit className={btnPrimary} pending="Making">Make the batch</Submit></div>
      </ActionForm>
    </div>
  );
}
