import Link from "next/link";
import { poBillCtx, loadPoBills } from "@/lib/po-bills";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordBill, markPaid, removeBill, linkVendor } from "./actions";

export const metadata = { title: "Purchase bills" };

const PO_WORD: Record<string, string> = { issued: "Issued", partly_received: "Partly received", received: "Received" };

// The vendor bill against each purchase order made in Eternity Operations, and whether it is paid.
export default async function PurchaseBills() {
  const ctx = await poBillCtx();
  const { orders, bills, vendors } = await loadPoBills(ctx);
  const l = loose(ctx.db);
  const canSet = ctx.caps.setup && !ctx.readOnly;
  const linkedPartyIds = vendors.filter((v) => v.partyId).map((v) => v.partyId as number);
  const [parties, vouchers] = await Promise.all([
    canSet ? l.from("party").select("id, name").eq("org_id", ctx.org.id).in("kind", ["vendor", "both"]).order("name").limit(1000) : Promise.resolve({ data: [] }),
    ctx.booksOn && canSet && linkedPartyIds.length
      ? l.from("voucher").select("id, number, date, reference, party_id, total").eq("org_id", ctx.org.id).eq("kind", "purchase_bill").eq("status", "posted").in("party_id", linkedPartyIds).order("date", { ascending: false }).limit(500)
      : Promise.resolve({ data: [] }),
  ]);
  const used = new Set(bills.map((b) => b.voucherId).filter((x): x is number => x != null));
  const free = ((vouchers.data ?? []) as { id: number; number: string; date: string; reference: string | null; party_id: number; total: number }[]).filter((v) => !used.has(v.id));
  const ps = (parties.data ?? []) as { id: number; name: string }[];
  const unlinked = vendors.filter((v) => !v.partyId);
  return (
    <div>
      <PageHeader title="Purchase bills" sub={ctx.booksOn ? "Orders made in Eternity Operations. The vendor's bill is a purchase bill in Bills, linked here; it is paid when its payment is posted." : "Orders made in Eternity Operations. Record the vendor's bill and mark it paid with the payment reference."} />
      {ctx.booksOn && unlinked.length > 0 && (
        <Section title="Link vendors" desc="Link each vendor of an order to a vendor in your books, or make the Finance vendor from the order's vendor details.">
          <div className="grid gap-3">
            {unlinked.map((v) => (
              <ActionForm key={v.vendorId} action={linkVendor} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="vendor_id" value={v.vendorId} />
                <div className="min-w-[200px]"><p className="text-[13.5px] font-medium text-cx-text">{v.name}</p><p className="text-[12px] text-cx-muted">{v.gstin ?? "No GSTIN"}, {v.orders} order{v.orders === 1 ? "" : "s"}</p></div>
                <div><label className={labelCls} htmlFor={`pv-${v.vendorId}`}>Finance vendor</label>
                  <select id={`pv-${v.vendorId}`} name="party_id" className={inputCls}><option value="">Make a new one from this vendor</option>{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
                <Submit className={btnGhost} pending="Saving">Link</Submit>
              </ActionForm>
            ))}
          </div>
        </Section>
      )}
      <div className="mt-4">
        <Section title="Orders" flush>
          {!orders.length ? <Empty>No purchase order has been issued yet. Orders are made in Eternity Operations.</Empty> : (
            <Table head={[{ label: "Order" }, { label: "Vendor" }, { label: "Order total", right: true }, { label: "Received", right: true }, { label: "Billed", right: true }, { label: "Paid", right: true }, { label: "" }]}>
              {orders.map((o) => (
                <tr key={o.poId}>
                  <td className={td}><span className="font-medium text-cx-text">{o.poNo}</span><span className="block text-[12px] text-cx-muted">{fmtDate(o.poDate)}, {PO_WORD[o.status] ?? o.status}</span></td>
                  <td className={td}>{o.vendor}{ctx.booksOn && !o.partyId ? <span className="block text-[12px] text-cx-muted">Not linked to a Finance vendor</span> : null}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(o.total)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(o.received)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(o.billed, true)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(o.paid, true)}</td>
                  <td className={`${td} text-right`}>
                    {canSet && (
                      <details className="text-left"><summary className={`cursor-pointer text-[13px] ${linkCls}`}>Record a bill</summary>
                        {ctx.booksOn ? (
                          !o.partyId ? <p className="mt-2 max-w-xs text-[13px] text-cx-muted">Link this vendor above first.</p> : (
                            <ActionForm action={recordBill} reset className="mt-2 grid min-w-[300px] gap-2">
                              <input type="hidden" name="po_id" value={o.poId} /><input type="hidden" name="books" value="1" />
                              <div><label className={labelCls} htmlFor={`vo-${o.poId}`}>Posted purchase bill of this vendor</label>
                                <select id={`vo-${o.poId}`} name="voucher_id" className={inputCls}><option value="">{free.some((v) => v.party_id === o.partyId) ? "Choose" : "None waiting"}</option>
                                  {free.filter((v) => v.party_id === o.partyId).map((v) => <option key={v.id} value={v.id}>{v.number} {v.reference ?? ""}, {fmtDate(v.date)}, {amt(v.total)}</option>)}</select></div>
                              <p className="text-[12px] text-cx-muted">Not made yet? <Link href={`/bills/new?party=${o.partyId}`} className={linkCls}>Make the bill in Bills</Link>, post it, then link it here.</p>
                              <div><Submit className={btnPrimary} pending="Saving">Link the bill</Submit></div>
                            </ActionForm>
                          )
                        ) : (
                          <ActionForm action={recordBill} reset className="mt-2 grid min-w-[300px] gap-2">
                            <input type="hidden" name="po_id" value={o.poId} />
                            <div><label className={labelCls} htmlFor={`bn-${o.poId}`}>Bill number</label><input id={`bn-${o.poId}`} name="bill_no" maxLength={60} className={inputCls} required /></div>
                            <div><label className={labelCls} htmlFor={`bd-${o.poId}`}>Bill date</label><input id={`bd-${o.poId}`} type="date" name="bill_date" defaultValue={todayIST()} max={todayIST()} className={inputCls} required /></div>
                            <div><label className={labelCls} htmlFor={`ba-${o.poId}`}>Amount (₹)</label><input id={`ba-${o.poId}`} name="amount" inputMode="decimal" className={inputCls} required /></div>
                            <div><label className={labelCls} htmlFor={`bt-${o.poId}`}>Note</label><input id={`bt-${o.poId}`} name="note" maxLength={300} className={inputCls} /></div>
                            <div><Submit className={btnPrimary} pending="Saving">Record the bill</Submit></div>
                          </ActionForm>
                        )}
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
      <div className="mt-4">
        <Section title="Bills" flush>
          {!bills.length ? <Empty>No vendor bill is recorded against an order yet.</Empty> : (
            <Table head={[{ label: "Bill" }, { label: "Order" }, { label: "Vendor" }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
              {bills.map((b) => (
                <tr key={b.id}>
                  <td className={td}><span className="font-medium text-cx-text">{b.billNo}</span><span className="block text-[12px] text-cx-muted">{fmtDate(b.billDate)}{b.voucherNumber ? `, Finance bill ${b.voucherNumber}` : ""}</span></td>
                  <td className={td}>{b.poNo}</td><td className={td}>{b.vendor}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(b.amount)}</td>
                  <td className={td}>{b.paid ? "Paid" : "Unpaid"}{b.paid && b.payRef ? <span className="block text-[12px] text-cx-muted">{b.payRef}{b.paidOn ? `, ${fmtDate(b.paidOn)}` : ""}</span> : null}{!b.paid && b.voucherId ? <span className="block text-[12px] text-cx-muted"><Link href="/payments/new" className={linkCls}>Pay it in Payments</Link></span> : null}</td>
                  <td className={`${td} text-right`}>
                    {canSet && !b.paid && !b.voucherId && (
                      <ActionForm action={markPaid} className="inline-flex flex-wrap items-end justify-end gap-1">
                        <input type="hidden" name="id" value={b.id} />
                        <input name="reference" placeholder="Cheque, UTR or voucher no" aria-label="Payment reference" maxLength={80} className={`${inputCls} !w-44`} required />
                        <input required type="date" name="paid_on" defaultValue={todayIST()} max={todayIST()} aria-label="Paid on" className={`${inputCls} !w-36`} />
                        <Submit className={btnGhost} pending="Saving">Mark paid</Submit>
                      </ActionForm>
                    )}
                    {canSet && !b.paid && (
                      <ActionForm action={removeBill} className="mt-1 inline"><input type="hidden" name="id" value={b.id} /><Submit className="text-[13px] text-cx-muted underline-offset-2 hover:text-cx-bad hover:underline" pending="Removing">Remove</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}
