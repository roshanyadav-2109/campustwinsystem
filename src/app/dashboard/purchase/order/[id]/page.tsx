import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { Btn, Card, Chip, Empty, Kv, PageHead } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { getAccess, getItems, getPoPage, PO_STATUS } from "@/lib/data/purchase";
import { BillForm, PayBill, PoActions, ReceiveForm } from "@/components/purchase/forms";

const BASE = "/dashboard/purchase";

// One purchase order: lines with what has come in, goods receipts, and the vendor's bills.
export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, { id }, access] = await Promise.all([getSession(), params, getAccess()]);
  if (!session) return null;
  const back = { href: `${BASE}?view=orders`, label: "Orders" };
  const n = Number(id);
  const page = access.reader && Number.isInteger(n) && n > 0 ? await getPoPage(n) : null;
  if (!page) return <div className="mx-auto max-w-[1240px]"><PageHead title="Purchase order" back={back} /><Card><Empty icon="overview" title="This order could not be found" /></Card></div>;
  const { po, vendor, lines, grns, bills } = page;
  const items = access.desk && (po.status === "issued" || po.status === "partly_received") ? await getItems() : [];
  const live = po.status === "issued" || po.status === "partly_received";
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title={po.poNo} back={back} sub={<Chip tone={po.status === "received" ? "ok" : po.status === "cancelled" ? "bad" : "link"}>{PO_STATUS[po.status]}{po.closedShort ? ", closed short" : ""}</Chip>}>
        {po.status !== "cancelled" && <Btn href={`${BASE}/order/${po.id}/print`}>Print</Btn>}
      </PageHead>
      <Card title="Order">
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <Kv k="Vendor" v={po.vendorName} /><Kv k="GSTIN" v={vendor?.gstin ?? "-"} /><Kv k="Order date" v={fmtDay(po.poDate)} /><Kv k="Delivery by" v={fmtDay(po.deliveryDate)} />
          <Kv k="Request" v={<Link prefetch={false} href={`${BASE}/request/${po.requestId}`} className="ct-title-link">{po.reqNo ?? ""}</Link>} /><Kv k="For" v={po.deptName} />
          <Kv k="Payment terms" v={po.paymentTerms ?? "-"} /><Kv k="Deliver to" v={po.shipTo ?? "-"} />
        </div>
        {po.deliveryTerms && <p className="ct-meta mt-2">Delivery terms: {po.deliveryTerms}</p>}
        {po.note && <p className="ct-meta mt-1">{po.note}</p>}
        {po.cancelReason && <p className="ct-meta mt-1">Cancelled: {po.cancelReason}</p>}
      </Card>
      <Card flush title="Items">
        <table className="ct-table">
          <thead><tr><th>Item</th><th className="text-right">Ordered</th><th className="text-right">Received</th><th className="text-right">Rejected</th><th className="text-right">Rate</th><th className="text-right">GST</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right tabular-nums">{l.received}</td><td className="text-right tabular-nums">{l.rejected || "-"}</td><td className="text-right tabular-nums">{fmtMoney(l.rate)}</td><td className="text-right tabular-nums">{l.gstPercent}%</td><td className="text-right tabular-nums">{fmtMoney(l.amount + l.tax)}</td></tr>)}
            <tr><td colSpan={6} className="text-right">Amount</td><td className="text-right tabular-nums">{fmtMoney(po.subtotal)}</td></tr>
            <tr><td colSpan={6} className="text-right">GST</td><td className="text-right tabular-nums">{fmtMoney(po.taxTotal)}</td></tr>
            <tr><td colSpan={6} className="text-right font-medium">Total</td><td className="text-right font-medium tabular-nums">{fmtMoney(po.total)}</td></tr>
          </tbody>
        </table>
      </Card>
      {access.desk && (po.status === "draft" || live) && <Card title="Order actions"><div className="mt-2"><PoActions po={po} /></div></Card>}
      {access.desk && live && <ReceiveForm po={po} lines={lines} items={items} />}
      <Card title="Goods receipts">
        {grns.length === 0 ? <p className="ct-meta py-2">Nothing received yet.</p> : (
          <div className="mt-2 flex flex-col gap-3">
            {grns.map((g) => (
              <div key={g.id} className="rounded-[6px] border border-[var(--ct-line)] p-3">
                <div className="text-[13px] font-medium">{g.grnNo}</div>
                <div className="ct-meta">{fmtDay(g.receivedOn)}{g.receivedBy ? `, received by ${g.receivedBy}` : ""}{g.challanNo ? `, challan ${g.challanNo}` : ""}{g.remarks ? `. ${g.remarks}` : ""}</div>
                <ul className="mt-1 text-[13px]">{g.lines.map((l, i) => <li key={i}>{l.description}: {l.accepted} accepted{l.rejected ? `, ${l.rejected} rejected` : ""}{l.remarks ? ` (${l.remarks})` : ""}</li>)}</ul>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Vendor bills" meta="Reference and payment status only; the books are kept in Eternity Finance.">
        {bills.length === 0 ? <p className="ct-meta py-2">No bill recorded.</p> : (
          <table className="ct-table mt-2"><tbody>{bills.map((b) => (
            <tr key={b.id}><td>{b.billNo}<div className="ct-meta">{fmtDay(b.billDate)}</div></td><td className="text-right tabular-nums">{fmtMoney(b.amount)}</td>
              <td>{b.status === "paid" ? <Chip tone="ok">Paid {fmtDay(b.paidOn)}, {b.payRef}</Chip> : access.finance ? <PayBill id={b.id} /> : <Chip tone="bad">Unpaid</Chip>}</td></tr>))}</tbody></table>
        )}
        {(access.desk || access.finance) && po.status !== "draft" && po.status !== "cancelled" && <BillForm poId={po.id} total={Math.max(po.total - po.billed, 0)} />}
      </Card>
    </div>
  );
}
