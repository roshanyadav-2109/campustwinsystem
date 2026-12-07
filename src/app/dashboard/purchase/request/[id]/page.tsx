import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { Card, Chip, Empty, Kv, PageHead } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { getAccess, getItems, getLookups, getRequestPage, getRules, getVendors, LEVEL, PO_STATUS } from "@/lib/data/purchase";
import { EditRequest, QuoteSection, RequestActions } from "@/components/purchase/forms";
import { reqStatusText } from "@/components/purchase/views";

const BASE = "/dashboard/purchase";

// One purchase request: what is asked for, the approval trail, and (for the store desk) quotations and the order.
export default async function PurchaseRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, { id }, access] = await Promise.all([getSession(), params, getAccess()]);
  if (!session) return null;
  const n = Number(id);
  const page = Number.isInteger(n) && n > 0 ? await getRequestPage(n) : null;
  const back = { href: `${BASE}?view=requests`, label: "Requests" };
  if (!page) return <div className="mx-auto max-w-[1240px]"><PageHead title="Purchase request" back={back} /><Card><Empty icon="overview" title="This request could not be found" /></Card></div>;
  const { request: r, lines, steps, quotes, pos } = page;
  const mine = session.staffId === r.requestedBy;
  const showQuotes = access.reader && (r.status === "approved" || r.status === "ordered");
  const [lk, items, vendors, rules] = await Promise.all([
    mine && r.status === "draft" ? getLookups() : Promise.resolve({ departments: [], staff: [] }),
    mine && r.status === "draft" ? getItems() : Promise.resolve([]),
    showQuotes ? getVendors() : Promise.resolve([]),
    showQuotes ? getRules().then((x) => x.rules) : Promise.resolve({ quoteAbove: 25000, quoteMin: 3, overrunPct: 10 }),
  ]);
  const livePo = pos.find((p) => p.status !== "cancelled");
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title={r.reqNo ?? "Draft request"} back={back} sub={<Chip tone={r.status === "approved" ? "ok" : r.status === "rejected" || r.status === "cancelled" ? "bad" : "link"}>{reqStatusText(r)}</Chip>} />
      <Card title="Request">
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <Kv k="For" v={r.deptName} /><Kv k="Raised by" v={r.requesterName} /><Kv k="Needed by" v={fmtDay(r.neededBy)} /><Kv k="Estimate" v={fmtMoney(r.estTotal)} />
        </div>
        <p className="mt-3 text-[13px]">{r.purpose}</p>
        {r.decisionNote && <p className="ct-meta mt-2">Note: {r.decisionNote}</p>}
        {r.cancelReason && <p className="ct-meta mt-2">Cancelled: {r.cancelReason}</p>}
        {livePo && <p className="mt-2 text-[13px]">Order: <Link prefetch={false} href={`${BASE}/order/${livePo.id}`} className="ct-title-link">{livePo.poNo}</Link>, {PO_STATUS[livePo.status]}</p>}
      </Card>
      <Card flush title="Items">
        <table className="ct-table">
          <thead><tr><th>Item</th><th className="text-right">Quantity</th><th className="text-right">Estimated rate</th><th className="text-right">Estimate</th></tr></thead>
          <tbody>
            {lines.map((l) => <tr key={l.id}><td>{l.description}{l.category ? <div className="ct-meta">{l.category}{l.itemId ? ", in the stock list" : ""}</div> : null}</td><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right tabular-nums">{fmtMoney(l.estRate)}</td><td className="text-right tabular-nums">{fmtMoney(l.estAmount)}</td></tr>)}
            <tr><td colSpan={3} className="text-right font-medium">Estimated total</td><td className="text-right font-medium tabular-nums">{fmtMoney(r.estTotal)}</td></tr>
          </tbody>
        </table>
      </Card>
      {steps.length > 0 && (
        <Card title="Approval">
          <ol className="mt-2 flex flex-col gap-2">
            {steps.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-2 text-[13px]">
                <span className="w-44 font-medium">{LEVEL[s.level]}</span>
                <Chip tone={s.status === "approved" ? "ok" : s.status === "rejected" ? "bad" : s.status === "pending" ? "link" : "neutral"}>{s.status === "pending" ? "Waiting" : s.status === "approved" ? "Approved" : s.status === "rejected" ? "Rejected" : "Skipped"}</Chip>
                <span className="ct-meta">{[s.decidedName, s.decidedAt ? fmtDay(s.decidedAt) : null, s.note].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {(mine || page.myTurn) && (r.status === "draft" || r.status === "pending" || r.status === "approved" || page.myTurn) && (
        <Card title={page.myTurn ? "Your decision" : "Actions"}><div className="mt-2"><RequestActions r={r} mine={mine} myTurn={page.myTurn} /></div></Card>
      )}
      {mine && r.status === "draft" && <EditRequest r={r} lines={lines} departments={lk.departments} items={items} />}
      {showQuotes && <QuoteSection r={r} lines={lines} quotes={quotes} vendors={vendors} rules={rules} canDesk={access.desk} locked={r.status === "ordered"} hasPo={!!livePo} />}
    </div>
  );
}
