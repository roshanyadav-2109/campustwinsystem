import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnQuiet, inputBase, labelCls, td, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordCheque, voidCheque } from "./actions";

export const metadata = { title: "Cheque printing" };
type Chq = { id: number; bank_account_id: number; cheque_no: string; payee: string; amount: number; cheque_date: string; status: string; void_reason: string | null };

export default async function Cheques() {
  const ctx = await bankCtx("view");
  const l = loose(ctx.db);
  const [{ data: banks }, { data }] = await Promise.all([
    l.from("bank_account").select("id, label").eq("org_id", ctx.org.id).eq("active", true).order("label"),
    l.from("cheque_print").select("id, bank_account_id, cheque_no, payee, amount, cheque_date, status, void_reason").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(100),
  ]);
  const bl = (banks ?? []) as { id: number; label: string }[], list = (data ?? []) as Chq[];
  const label = new Map(bl.map((b) => [b.id, b.label]));
  const lastNo = (id: number) => Math.max(0, ...list.filter((c) => c.bank_account_id === id && /^\d+$/.test(c.cheque_no)).map((c) => Number(c.cheque_no)));
  return (
    <div>
      <PageHeader title="Cheque printing" sub="Print on your own cheque leaf, with the amount in words" />
      {ctx.manage && (bl.length === 0 ? <Empty>Add a bank account first.</Empty> : (
        <Section title="New cheque" desc="Recording the cheque keeps a register of numbers used. It does not post a payment: record the payment in Payments as usual.">
          <ActionForm action={recordCheque} className="grid max-w-[720px] gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="bank">Bank account</label><select id="bank" name="bank" className={`${inputBase} w-full`}>{bl.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="no">Cheque number</label><input id="no" name="no" required inputMode="numeric" defaultValue={lastNo(bl[0].id) ? String(lastNo(bl[0].id) + 1).padStart(6, "0") : ""} className={`${inputBase} w-full`} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="payee">Pay to</label><input id="payee" name="payee" required maxLength={120} className={`${inputBase} w-full`} /></div>
            <div><label className={labelCls} htmlFor="amount">Amount (rupees)</label><input id="amount" name="amount" required inputMode="decimal" className={`${inputBase} w-full`} /></div>
            <div><label className={labelCls} htmlFor="date">Cheque date</label><input id="date" name="date" type="date" defaultValue={todayIST()} required className={`${inputBase} w-full`} /></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="ac" defaultChecked className="h-4 w-4 accent-cx-text" /> Account payee crossing</label>
            <div className="flex items-end"><Submit className={btnPrimary} pending="Saving">Record and print</Submit></div>
          </ActionForm>
        </Section>
      ))}
      <Section title="Register" flush>
        {list.length === 0 ? <Empty>No cheques recorded.</Empty> : (
          <table className="w-full text-[13.5px]"><tbody className="divide-y divide-cx-line">
            {list.map((c) => (
              <tr key={c.id}>
                <td className={td}>{c.cheque_no}<span className="block text-[12px] text-cx-muted">{label.get(c.bank_account_id)}</span></td>
                <td className={td}>{c.payee}</td><td className={td}>{fmtDate(c.cheque_date)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(c.amount)}</td>
                <td className={td}>{c.status === "void" ? <Status tone="off">Void: {c.void_reason}</Status> : <Status tone="ok">Printed</Status>}</td>
                <td className={`${td} pr-5 text-right`}>
                  {c.status !== "void" && ctx.manage && (
                    <span className="flex items-center justify-end gap-3">
                      <Link href={`/print/cheque/${c.id}`} className={linkCls}>Print again</Link>
                      <ActionForm action={voidCheque} className="flex items-center gap-1"><input type="hidden" name="id" value={c.id} /><input name="reason" required placeholder="Reason" aria-label="Reason for voiding" className={`${inputBase} w-28`} /><Submit className={btnQuiet} pending="Saving">Void</Submit></ActionForm>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
      </Section>
    </div>
  );
}
