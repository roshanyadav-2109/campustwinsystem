import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendToOps } from "@/lib/ops-redirect";
import { PageHead } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { FactBlocks } from "@/components/student/record-list";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { getDepartments, getItems, getRequestPage } from "@/lib/data/purchase";
import { RequestActions } from "@/components/purchase/forms";
import { NoRequest, ReqState } from "@/components/purchase/views";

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
  if (!page) return <NoRequest title="This request could not be found." back />;
  const { request: r, lines, steps, poNo } = page;
  const [departments, items] = await Promise.all([r.status === "draft" ? getDepartments() : Promise.resolve([]), r.status === "draft" ? getItems() : Promise.resolve([])]);
  const titles = Object.fromEntries(steps.map((s) => [s.level, s.title]));
  const step = (t: string) => (t === "approved" ? <span className="kc-word"><Sign kind="ok" size={18} />Approved</span> : t === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />Rejected</span> : t === "pending" ? "Waiting" : "Skipped");
  return (
    <div>
      <PageHead title={r.reqNo ?? "Draft request"} back={{ href: BASE, label: "Purchase requests" }}><RequestActions r={r} lines={lines} departments={departments} items={items} /></PageHead>
      <FactBlocks facts={[["Status", <ReqState key="s" r={r} titles={titles} />], ["Department", r.deptName], ["Needed by", fmtDay(r.neededBy)], ["Order", poNo]]} />
      <div className="mb-8 max-w-[820px] space-y-2">
        <p>{r.purpose}</p>
        {r.decisionNote && <p>Note: {r.decisionNote}</p>}
        {r.cancelReason && <p>Cancelled: {r.cancelReason}</p>}
      </div>
      <div className="space-y-9">
        <section>
          <h2 className="t-h2 mb-3 text-ink-900">Items</h2>
          <div className="overflow-x-auto"><table className="w-full lg:max-w-[1000px]">
            <thead><tr><th className="text-left">Item</th><th className="w-[18%] text-right">Quantity</th><th className="w-[20%] text-right">Rate, about</th><th className="w-[20%] text-right">Amount, about</th></tr></thead>
            <tbody>
              {lines.map((l) => <tr key={l.id}><th scope="row" className="text-left">{l.description}</th><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right tabular-nums">{fmtMoney(l.estRate)}</td><td className="text-right tabular-nums">{fmtMoney(l.estAmount)}</td></tr>)}
              <tr className="font-semibold"><th scope="row" className="text-left" colSpan={3}>Total</th><td className="text-right tabular-nums">{fmtMoney(r.estTotal)}</td></tr>
            </tbody>
          </table></div>
        </section>
        {steps.length > 0 && (
          <section>
            <h2 className="t-h2 mb-3 text-ink-900">Approval</h2>
            <div className="overflow-x-auto"><table className="w-full lg:max-w-[1000px]">
              <thead><tr>{["Who approves", "Decision", "By", "On", "Note"].map((h) => <th key={h} className="text-left">{h}</th>)}</tr></thead>
              <tbody>{steps.map((s) => <tr key={s.id}><th scope="row" className="text-left">{s.title}</th><td>{step(s.status)}</td><td>{s.decidedName}</td><td>{s.decidedAt && fmtDay(s.decidedAt)}</td><td>{s.note}</td></tr>)}</tbody>
            </table></div>
          </section>
        )}
      </div>
    </div>
  );
}
