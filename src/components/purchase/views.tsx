import Link from "@/components/ui/hover-link";
import { Card, Chip, Choice } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { IssueAck, NewRequest } from "@/components/purchase/forms";
import { REQ_STATUS, type Issue, type Item, type Request } from "@/lib/data/purchase";

const BASE = "/dashboard/purchase";
const tone = (s: string): "ok" | "bad" | "neutral" | "link" => (s === "approved" ? "ok" : s === "rejected" || s === "cancelled" ? "bad" : s === "pending" || s === "ordered" ? "link" : "neutral");
const Dash = ({ text }: { text: string }) => <p className="ct-meta py-2">{text}</p>;
export const reqStatusText = (r: Request, titles: Record<string, string>) =>
  r.status === "pending" && r.waitingFor ? `Waiting for ${(titles[r.waitingFor] ?? "approval").toLowerCase()}` : REQ_STATUS[r.status];

/** "My requests": what I asked for and where each one stands; what the store issued to me. */
export function MyRequestsView({ requests, status, departments, items, issues, titles }: {
  requests: Request[]; status: string; departments: { id: number; name: string }[]; items: Item[]; issues: Issue[]; titles: Record<string, string>;
}) {
  const shown = status ? requests.filter((r) => r.status === status) : requests;
  return (
    <div className="flex flex-col gap-4">
      <NewRequest departments={departments} items={items} />
      <Choice label="Show" items={[{ href: BASE, label: "All", active: !status }, ...(["draft", "pending", "approved", "ordered", "rejected", "cancelled"] as const).map((s) => ({ href: `${BASE}?status=${s}`, label: REQ_STATUS[s], active: status === s }))]} />
      {shown.length === 0 ? <Card><Dash text="You have not raised any purchase requests." /></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Request</th><th>For</th><th className="text-right">Estimate</th><th>Needed by</th><th>Status</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}>
                <td><Link prefetch={false} href={`${BASE}/request/${r.id}`} className="ct-title-link">{r.reqNo ?? "Draft"}</Link><div className="ct-meta">{r.purpose.slice(0, 80)}</div></td>
                <td>{r.deptName}</td><td className="text-right tabular-nums">{fmtMoney(r.estTotal)}</td><td className="tabular-nums">{fmtDay(r.neededBy)}</td>
                <td><Chip tone={tone(r.status)}>{reqStatusText(r, titles)}</Chip></td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
      {issues.length > 0 && (
        <Card title="Issued to you">
          <table className="ct-table mt-2"><tbody>{issues.map((i) => (
            <tr key={i.id}><td>{i.issueNo}<div className="ct-meta">{fmtDay(i.issuedAt)}</div></td><td>{i.itemName}</td><td className="text-right tabular-nums">{i.qty} {i.unit}</td>
              <td><Chip tone={i.status === "issued" ? "link" : "ok"}>{i.status === "issued" ? "Waiting for you to acknowledge" : i.status === "acknowledged" ? "Acknowledged" : "Returned"}</Chip></td>
              <td><IssueAck i={i} /></td></tr>))}</tbody></table>
        </Card>
      )}
    </div>
  );
}
