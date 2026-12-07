import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendToOps } from "@/lib/ops-redirect";
import { Card, Chip, Empty, Kv, PageHead } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { getDepartments, getItems, getRequestPage } from "@/lib/data/purchase";
import { EditRequest, RequestActions } from "@/components/purchase/forms";
import { reqStatusText } from "@/components/purchase/views";

const BASE = "/dashboard/purchase";

// One of my purchase requests: what I asked for and the approval trail. Approving, quotations and orders are in Eternity Operations.
export default async function PurchaseRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, { id }] = await Promise.all([getSession(), params]);
  if (!session) return null;
  const n = Number(id);
  if (Number.isInteger(n) && n > 0) sendToOps(session, "inventory", `/inventory/requests/${n}`);
  const page = session.staffId && Number.isInteger(n) && n > 0 ? await getRequestPage(n, session.staffId) : null;
  const back = { href: BASE, label: "Purchase requests" };
  if (!page) return <div className="mx-auto max-w-[1240px]"><PageHead title="Purchase request" back={back} /><Card><Empty icon="overview" title="This request could not be found" /></Card></div>;
  const { request: r, lines, steps, poNo } = page;
  const [departments, items] = await Promise.all([r.status === "draft" ? getDepartments() : Promise.resolve([]), r.status === "draft" ? getItems() : Promise.resolve([])]);
  const titles = Object.fromEntries(steps.map((s) => [s.level, s.title]));
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title={r.reqNo ?? "Draft request"} back={back} sub={<Chip tone={r.status === "approved" ? "ok" : r.status === "rejected" || r.status === "cancelled" ? "bad" : "link"}>{reqStatusText(r, titles)}</Chip>} />
      <Card title="Request">
        <div className="mt-2 grid gap-3 sm:grid-cols-3"><Kv k="For" v={r.deptName} /><Kv k="Needed by" v={fmtDay(r.neededBy)} /><Kv k="Estimate" v={fmtMoney(r.estTotal)} /></div>
        <p className="mt-3 text-[13px]">{r.purpose}</p>
        {r.decisionNote && <p className="ct-meta mt-2">Note: {r.decisionNote}</p>}
        {r.cancelReason && <p className="ct-meta mt-2">Cancelled: {r.cancelReason}</p>}
        {poNo && <p className="mt-2 text-[13px]">Order {poNo} has been made for this request.</p>}
      </Card>
      <Card flush title="Items">
        <table className="ct-table">
          <thead><tr><th>Item</th><th className="text-right">Quantity</th><th className="text-right">Estimated rate</th><th className="text-right">Estimate</th></tr></thead>
          <tbody>
            {lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right tabular-nums">{fmtMoney(l.estRate)}</td><td className="text-right tabular-nums">{fmtMoney(l.estAmount)}</td></tr>)}
            <tr><td colSpan={3} className="text-right font-medium">Estimated total</td><td className="text-right font-medium tabular-nums">{fmtMoney(r.estTotal)}</td></tr>
          </tbody>
        </table>
      </Card>
      {steps.length > 0 && (
        <Card title="Approval">
          <ol className="mt-2 flex flex-col gap-2">
            {steps.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-2 text-[13px]">
                <span className="w-44 font-medium">{s.title}</span>
                <Chip tone={s.status === "approved" ? "ok" : s.status === "rejected" ? "bad" : s.status === "pending" ? "link" : "neutral"}>{s.status === "pending" ? "Waiting" : s.status === "approved" ? "Approved" : s.status === "rejected" ? "Rejected" : "Skipped"}</Chip>
                <span className="ct-meta">{[s.decidedName, s.decidedAt ? fmtDay(s.decidedAt) : null, s.note].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {["draft", "pending", "approved"].includes(r.status) && <Card title="Actions"><div className="mt-2"><RequestActions r={r} mine /></div></Card>}
      {r.status === "draft" && <EditRequest r={r} lines={lines} departments={departments} items={items} />}
    </div>
  );
}
