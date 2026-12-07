import Link from "@/components/ui/hover-link";
import { Btn, Card, Chip, Choice, Metric } from "@/ui/parts";
import { CsvButton } from "@/components/courses/csv-button";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { IssueActions, IssueForm, NewRequest, PayBill, ReorderPanel, VendorsPanel } from "@/components/purchase/forms";
import {
  LEVEL, PO_STATUS, REQ_STATUS, type Access, type Bill, type Issue, type Item, type LedgerRow, type Po, type Reorder, type Request, type SpendLine, type Vendor,
} from "@/lib/data/purchase";

const BASE = "/dashboard/purchase";
const money = (n: number) => fmtMoney(n);
const tone = (s: string): "ok" | "bad" | "neutral" | "link" => (s === "approved" || s === "received" || s === "paid" ? "ok" : s === "rejected" || s === "cancelled" ? "bad" : s === "pending" || s === "issued" || s === "partly_received" || s === "ordered" ? "link" : "neutral");
const Dash = ({ text }: { text: string }) => <p className="ct-meta py-2">{text}</p>;
export const reqStatusText = (r: Request) => (r.status === "pending" && r.waitingFor ? `Waiting for ${LEVEL[r.waitingFor].toLowerCase()}` : REQ_STATUS[r.status]);

// ---------------------------------------------------------------------------------------------------------------- requests
export function RequestsView({ requests, access, status, departments, items, myStaffId, issues }: {
  requests: Request[]; access: Access; status: string; departments: { id: number; name: string }[]; items: Item[]; myStaffId: number; issues: Issue[];
}) {
  const shown = status ? requests.filter((r) => r.status === status) : requests;
  const mine = issues.filter((i) => i.toStaffId === myStaffId);
  return (
    <div className="flex flex-col gap-4">
      <NewRequest departments={departments} items={items} />
      <Choice label="Show" items={[{ href: `${BASE}?view=requests`, label: "All", active: !status }, ...(["draft", "pending", "approved", "ordered", "rejected", "cancelled"] as const).map((s) => ({ href: `${BASE}?view=requests&status=${s}`, label: REQ_STATUS[s], active: status === s }))]} />
      {shown.length === 0 ? <Card><Dash text="No purchase requests here." /></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Request</th><th>For</th>{access.reader && <th>Raised by</th>}<th className="text-right">Estimate</th><th>Needed by</th><th>Status</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}>
                <td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo ?? "Draft"}</Link><div className="ct-meta">{r.purpose.slice(0, 80)}{r.reorder ? " (reorder)" : ""}</div></td>
                <td>{r.deptName}</td>{access.reader && <td>{r.requesterName}</td>}
                <td className="text-right tabular-nums">{money(r.estTotal)}</td><td className="tabular-nums">{fmtDay(r.neededBy)}</td>
                <td><Chip tone={tone(r.status)}>{reqStatusText(r)}</Chip></td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
      {mine.length > 0 && (
        <Card title="Issued to you">
          <table className="ct-table mt-2"><tbody>{mine.map((i) => (
            <tr key={i.id}><td>{i.issueNo}<div className="ct-meta">{fmtDay(i.issuedAt)}</div></td><td>{i.itemName}</td><td className="text-right tabular-nums">{i.qty} {i.unit}</td>
              <td><Chip tone={i.status === "issued" ? "link" : "ok"}>{i.status === "issued" ? "Waiting for you to acknowledge" : i.status === "acknowledged" ? "Acknowledged" : "Returned"}</Chip></td>
              <td><IssueActions i={i} canDesk={false} mine /></td></tr>))}</tbody></table>
        </Card>
      )}
    </div>
  );
}

export function ApprovalsView({ requests, queue }: { requests: Request[]; queue: number[] }) {
  const mine = requests.filter((r) => queue.includes(r.id));
  const all = requests.filter((r) => r.status === "pending" && !queue.includes(r.id));
  return (
    <div className="flex flex-col gap-4">
      <Card title="Waiting for you">
        {mine.length === 0 ? <Dash text="Nothing is waiting for your decision." /> : (
          <table className="ct-table mt-2"><tbody>{mine.map((r) => (
            <tr key={r.id}><td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo}</Link><div className="ct-meta">{r.purpose.slice(0, 90)}</div></td>
              <td>{r.deptName}<div className="ct-meta">{r.requesterName}</div></td><td className="text-right tabular-nums">{money(r.estTotal)}</td><td className="text-right"><Btn size={28} href={`${BASE}/request/${r.id}`}>Open</Btn></td></tr>))}</tbody></table>
        )}
      </Card>
      {all.length > 0 && (
        <Card title="Waiting for others">
          <table className="ct-table mt-2"><tbody>{all.map((r) => (
            <tr key={r.id}><td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo}</Link><div className="ct-meta">{r.purpose.slice(0, 90)}</div></td>
              <td>{r.deptName}<div className="ct-meta">{r.requesterName}</div></td><td className="text-right tabular-nums">{money(r.estTotal)}</td><td>{r.waitingFor ? LEVEL[r.waitingFor] : ""}</td></tr>))}</tbody></table>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- orders and bills
export function OrdersView({ orders, requests, status }: { orders: Po[]; requests: Request[]; status: string }) {
  const toOrder = requests.filter((r) => r.status === "approved");
  const shown = status ? orders.filter((o) => o.status === status) : orders;
  return (
    <div className="flex flex-col gap-4">
      <Card title="Approved, to be ordered" count={toOrder.length || undefined}>
        {toOrder.length === 0 ? <Dash text="No approved request is waiting for quotations or an order." /> : (
          <table className="ct-table mt-2"><tbody>{toOrder.map((r) => (
            <tr key={r.id}><td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo}</Link><div className="ct-meta">{r.purpose.slice(0, 90)}</div></td>
              <td>{r.deptName}</td><td className="text-right tabular-nums">{money(r.estTotal)}</td><td>{r.chosenQuoteId ? "Quotation chosen" : "Needs quotations"}</td></tr>))}</tbody></table>
        )}
      </Card>
      <Choice label="Show orders" items={[{ href: `${BASE}?view=orders`, label: "All", active: !status }, ...(Object.keys(PO_STATUS) as (keyof typeof PO_STATUS)[]).map((s) => ({ href: `${BASE}?view=orders&status=${s}`, label: PO_STATUS[s], active: status === s }))]} />
      {shown.length === 0 ? <Card><Dash text="No purchase orders here." /></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Order</th><th>Vendor</th><th>For</th><th className="text-right">Total</th><th>Delivery</th><th>Status</th></tr></thead>
            <tbody>{shown.map((o) => (
              <tr key={o.id}>
                <td><Link prefetch={false} href={`${BASE}/order/${o.id}`} className="ct-title-link">{o.poNo}</Link><div className="ct-meta">{fmtDay(o.poDate)}</div></td>
                <td>{o.vendorName}</td><td>{o.deptName}<div className="ct-meta">{o.reqNo}</div></td><td className="text-right tabular-nums">{money(o.total)}</td>
                <td className="tabular-nums">{fmtDay(o.deliveryDate)}</td><td><Chip tone={tone(o.status)}>{PO_STATUS[o.status]}{o.closedShort ? ", closed short" : ""}</Chip></td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

export function BillsView({ bills, canPay }: { bills: Bill[]; canPay: boolean }) {
  const unpaid = bills.filter((b) => b.status === "unpaid").reduce((n, b) => n + b.amount, 0);
  return (
    <div className="flex flex-col gap-4">
      <Card flush>
        <div className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-3">
          <Metric label="Bills recorded" value={bills.length} zero={!bills.length} />
          <Metric label="Unpaid" value={unpaid ? money(unpaid) : 0} zero={!unpaid} kind={unpaid ? "due" : "neutral"} />
          <Metric label="Paid" value={money(bills.filter((b) => b.status === "paid").reduce((n, b) => n + b.amount, 0))} />
        </div>
      </Card>
      <Card title="Vendor bills" meta="Only the bill reference and whether it is paid. The books are kept in Eternity Finance." right={bills.length > 0 && <CsvButton filename="vendor-bills.csv" headers={["Bill no", "Bill date", "Vendor", "Order", "Amount", "Status", "Paid on", "Payment reference"]} rows={bills.map((b) => [b.billNo, b.billDate, b.vendorName, b.poNo, b.amount, b.status, b.paidOn, b.payRef])} />}>
        {bills.length === 0 ? <Dash text="No vendor bills recorded. Record a bill on the order page." /> : (
          <table className="ct-table mt-2">
            <tbody>{bills.map((b) => (
              <tr key={b.id}>
                <td>{b.billNo}<div className="ct-meta">{fmtDay(b.billDate)}</div></td><td>{b.vendorName}</td>
                <td><Link prefetch={false} href={`${BASE}/order/${b.poId}`} className="ct-title-link">{b.poNo}</Link></td><td className="text-right tabular-nums">{money(b.amount)}</td>
                <td>{b.status === "paid" ? <Chip tone="ok">Paid {fmtDay(b.paidOn)}, {b.payRef}</Chip> : canPay ? <PayBill id={b.id} /> : <Chip tone="bad">Unpaid</Chip>}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

export function VendorsView({ vendors, canEdit }: { vendors: Vendor[]; canEdit: boolean }) {
  return <VendorsPanel vendors={vendors} canEdit={canEdit} />;
}

// ---------------------------------------------------------------------------------------------------------------- store
export function StoreView({ items, issues, reorder, canDesk, departments, staff }: {
  items: Item[]; issues: Issue[]; reorder: Reorder[]; canDesk: boolean; departments: { id: number; name: string }[]; staff: { id: number; name: string }[];
}) {
  return (
    <div className="flex flex-col gap-4">
      {canDesk && <IssueForm items={items} departments={departments} staff={staff} />}
      {canDesk && <ReorderPanel rows={reorder} />}
      <Card title="Issues and returns" right={issues.length > 0 && <CsvButton filename="store-issues.csv" headers={["Issue", "Date", "Item", "Quantity", "Department", "Received by", "Status", "Returned"]} rows={issues.map((i) => [i.issueNo, i.issuedAt.slice(0, 10), i.itemName, i.qty, i.deptName, i.toName, i.status, i.returned])} />}>
        {issues.length === 0 ? <Dash text="Nothing has been issued yet." /> : (
          <table className="ct-table mt-2">
            <tbody>{issues.slice(0, 100).map((i) => (
              <tr key={i.id}>
                <td>{i.issueNo}<div className="ct-meta">{fmtDay(i.issuedAt)}{i.issuedByName ? `, by ${i.issuedByName}` : ""}</div></td>
                <td>{i.itemName}<div className="ct-meta">{i.purpose}</div></td><td className="text-right tabular-nums">{i.qty} {i.unit}{i.returned ? <div className="ct-meta">{i.returned} back</div> : null}</td>
                <td>{i.deptName}<div className="ct-meta">{i.toName}</div></td>
                <td><Chip tone={i.status === "issued" ? "link" : "ok"}>{i.status === "issued" ? "Not acknowledged" : i.status === "acknowledged" ? "Acknowledged" : "Returned"}</Chip></td>
                <td><IssueActions i={i} canDesk={canDesk} mine={false} /></td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- reports
type Tot = { amount: number; tax: number; n: Set<string> };
function group(lines: SpendLine[], key: (l: SpendLine) => string) {
  const m = new Map<string, Tot>();
  for (const l of lines) { const k = key(l) || "None"; const t = m.get(k) ?? { amount: 0, tax: 0, n: new Set<string>() }; t.amount += l.amount; t.tax += l.tax; t.n.add(l.poNo); m.set(k, t); }
  return [...m.entries()].sort((a, b) => b[1].amount + b[1].tax - (a[1].amount + a[1].tax));
}
function SpendCard({ title, file, rows }: { title: string; file: string; rows: [string, Tot][] }) {
  return (
    <Card title={title} right={rows.length > 0 && <CsvButton filename={file} headers={[title.replace("Spend by ", ""), "Orders", "Amount", "GST", "Total"]} rows={rows.map(([k, t]) => [k, t.n.size, t.amount, t.tax, t.amount + t.tax])} />}>
      {rows.length === 0 ? <Dash text="No orders issued yet." /> : (
        <table className="ct-table mt-2"><thead><tr><th>{title.replace("Spend by ", "")}</th><th className="text-right">Orders</th><th className="text-right">Amount</th><th className="text-right">GST</th><th className="text-right">Total</th></tr></thead>
          <tbody>{rows.map(([k, t]) => <tr key={k}><td>{k}</td><td className="text-right tabular-nums">{t.n.size}</td><td className="text-right tabular-nums">{money(t.amount)}</td><td className="text-right tabular-nums">{money(t.tax)}</td><td className="text-right tabular-nums">{money(t.amount + t.tax)}</td></tr>)}</tbody></table>
      )}
    </Card>
  );
}

export function ReportsView({ spend, requests, orders, items, itemId, ledger }: {
  spend: SpendLine[]; requests: Request[]; orders: Po[]; items: Item[]; itemId: number | null; ledger: { item: Item | null; rows: LedgerRow[] };
}) {
  const pending = requests.filter((r) => r.status === "pending");
  const open = orders.filter((o) => o.status === "issued" || o.status === "partly_received");
  const total = spend.reduce((n, l) => n + l.amount + l.tax, 0);
  return (
    <div className="flex flex-col gap-4">
      <Card flush>
        <div className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-4">
          <Metric label="Ordered so far" value={total ? money(total) : 0} zero={!total} />
          <Metric label="Waiting for approval" value={pending.length} zero={!pending.length} kind={pending.length ? "due" : "neutral"} />
          <Metric label="Open orders" value={open.length} zero={!open.length} />
          <Metric label="Open order value" value={open.reduce((n, o) => n + o.total, 0) ? money(open.reduce((n, o) => n + o.total, 0)) : 0} zero={!open.length} />
        </div>
      </Card>
      <SpendCard title="Spend by department" file="spend-by-department.csv" rows={group(spend, (l) => l.deptName)} />
      <SpendCard title="Spend by vendor" file="spend-by-vendor.csv" rows={group(spend, (l) => l.vendorName)} />
      <SpendCard title="Spend by category" file="spend-by-category.csv" rows={group(spend, (l) => l.category)} />
      <Card title="Pending approvals" right={pending.length > 0 && <CsvButton filename="pending-approvals.csv" headers={["Request", "For", "Raised by", "Estimate", "Waiting for", "Raised on"]} rows={pending.map((r) => [r.reqNo, r.deptName, r.requesterName, r.estTotal, r.waitingFor ? LEVEL[r.waitingFor] : "", r.submittedAt?.slice(0, 10) ?? ""])} />}>
        {pending.length === 0 ? <Dash text="Nothing is waiting." /> : (
          <table className="ct-table mt-2"><tbody>{pending.map((r) => <tr key={r.id}><td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo}</Link></td><td>{r.deptName}</td><td>{r.requesterName}</td><td className="text-right tabular-nums">{money(r.estTotal)}</td><td>{r.waitingFor ? LEVEL[r.waitingFor] : ""}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="Open purchase orders" right={open.length > 0 && <CsvButton filename="open-purchase-orders.csv" headers={["Order", "Vendor", "For", "Total", "Delivery date", "Status"]} rows={open.map((o) => [o.poNo, o.vendorName, o.deptName, o.total, o.deliveryDate, PO_STATUS[o.status]])} />}>
        {open.length === 0 ? <Dash text="No open orders." /> : (
          <table className="ct-table mt-2"><tbody>{open.map((o) => <tr key={o.id}><td><Link prefetch={false} href={`${BASE}/order/${o.id}`} className="ct-title-link">{o.poNo}</Link></td><td>{o.vendorName}</td><td>{o.deptName}</td><td className="text-right tabular-nums">{money(o.total)}</td><td className="tabular-nums">{fmtDay(o.deliveryDate)}</td><td>{PO_STATUS[o.status]}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="Stock ledger">
        <form method="get" action={BASE} className="mt-2 flex flex-wrap items-center gap-2">
          <input type="hidden" name="view" value="reports" />
          <select name="item" aria-label="Item" defaultValue={itemId ?? ""} className="ct-input h-8 min-w-60 rounded-sm border border-hair bg-white px-2 text-[13px]">
            <option value="">Choose an item</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <button type="submit" className="ct-btn ct-btn-28">Show</button>
          {ledger.item && ledger.rows.length > 0 && <CsvButton filename={`stock-ledger-${ledger.item.name.replace(/[^A-Za-z0-9]+/g, "-")}.csv`} headers={["Date", "Movement", "Quantity", "Person", "Department", "Note", "Balance"]} rows={ledger.rows.map((r) => [r.at.slice(0, 10), r.kind, r.qty, r.person, r.dept, r.note, r.balance])} />}
        </form>
        {ledger.item && (
          <div className="mt-3">
            <p className="ct-meta">{ledger.item.name}: {ledger.item.stock} {ledger.item.unit} in stock, reorder level {ledger.item.minStock}.</p>
            {ledger.rows.length === 0 ? <Dash text="No movements yet." /> : (
              <table className="ct-table mt-2"><thead><tr><th>Date</th><th>Movement</th><th className="text-right">Quantity</th><th>Person</th><th>Note</th><th className="text-right">Balance</th></tr></thead>
                <tbody>{ledger.rows.slice().reverse().map((r, i) => <tr key={i}><td className="tabular-nums">{fmtDay(r.at)}</td><td>{r.kind}</td><td className="text-right tabular-nums">{r.qty}</td><td>{[r.person, r.dept].filter(Boolean).join(", ")}</td><td>{r.note}</td><td className="text-right tabular-nums">{r.balance}</td></tr>)}</tbody></table>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
