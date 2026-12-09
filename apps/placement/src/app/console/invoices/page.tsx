import { requireOperator } from "@/lib/operator";
import { serviceClient } from "@/lib/service";
import { rupees } from "@/lib/billing";
import { fmtDate, todayIST } from "@/lib/format";
import { Section, Table, td, Empty, Status, inputBase, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordPayment, voidInvoice } from "../actions";

export const metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

type Inv = { id: number; org_id: string; number: string; period_start: string; quantity: number; amount_paise: number; status: string; due_on: string; paid_at: string | null; payment_method: string | null; payment_ref: string | null };

export default async function ConsoleInvoices() {
  await requireOperator();
  // the operator reads every customer's invoices (row security does not admit support, so it goes through the service key after the operator check)
  const { data } = await serviceClient("plc").from("invoice")
    .select("id, org_id, number, period_start, quantity, amount_paise, status, due_on, paid_at, payment_method, payment_ref")
    .order("status", { ascending: true }).order("id", { ascending: false }).limit(100);
  const rows = (data ?? []) as Inv[];
  const ids = [...new Set(rows.map((r) => r.org_id))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: o } = await serviceClient("core").from("organisation").select("id, name").in("id", ids);
    for (const x of o ?? []) names.set(x.id as string, x.name as string);
  }
  const today = todayIST();

  return (
    <Section title="Invoices" desc="Open invoices first. Record a payment when the money arrives; the account becomes active at once." flush>
      {rows.length ? (
        <Table head={[{ label: "Invoice" }, { label: "Organisation" }, { label: "Amount", right: true }, { label: "Status" }, { label: "Record payment" }]}>
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              <td className={td}><span className="text-cx-text">{r.number}</span><span className="block text-[12.5px] text-cx-muted">{fmtDate(r.period_start)} · {r.quantity} students</span></td>
              <td className={td}>{names.get(r.org_id) ?? "Unknown"}</td>
              <td className={`${td} text-right tabular-nums`}>{rupees(r.amount_paise)}</td>
              <td className={td}><Status tone={r.status === "paid" ? "ok" : r.status === "open" ? (r.due_on < today ? "bad" : "warn") : "off"}>{r.status === "paid" ? `Paid ${fmtDate(r.paid_at?.slice(0, 10))}` : r.status === "open" ? `Due ${fmtDate(r.due_on)}` : "Cancelled"}</Status>
                {r.status === "paid" && <span className="block text-[12px] text-cx-faint">{String(r.payment_method).replace("_", " ")}{r.payment_ref ? ` · ${r.payment_ref}` : ""}</span>}</td>
              <td className={td}>
                {r.status === "open" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <ActionForm action={recordPayment} className="flex flex-wrap items-center gap-1">
                      <input type="hidden" name="invoice" value={r.id} />
                      <label htmlFor={`m-${r.id}`} className="sr-only">Method</label>
                      <select id={`m-${r.id}`} name="method" className={`${inputBase} w-auto`}>
                        <option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="cash">Cash</option><option value="other">Other</option>
                      </select>
                      <label htmlFor={`r-${r.id}`} className="text-[12.5px] text-cx-muted">Reference</label>
                      <input id={`r-${r.id}`} name="ref" required maxLength={120} placeholder="UTR or reference" className={`${inputBase} w-36`} />
                      <label htmlFor={`d-${r.id}`} className="sr-only">Paid on</label>
                      <input id={`d-${r.id}`} name="paid_on" type="date" defaultValue={today} className={`${inputBase} w-auto`} />
                      <Submit className={btnGhost} pending="Recording">Mark paid</Submit>
                    </ActionForm>
                    <ActionForm action={voidInvoice}><input type="hidden" name="invoice" value={r.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel invoice</Submit></ActionForm>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No invoices yet. Raise them from Customers.</Empty>}
    </Section>
  );
}
