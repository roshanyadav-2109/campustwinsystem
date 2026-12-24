// My purchase requests: what I asked for and where each one stands, and what the store issued to me.
import { Btn, PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { IssueAck, NewRequest } from "@/components/purchase/forms";
import { REQ_STATUS, type Issue, type Item, type ReqStatus, type Request } from "@/lib/data/purchase";

const BASE = "/dashboard/purchase";
export function ReqState({ r, titles }: { r: Request; titles: Record<string, string> }) {
  if (r.status === "approved" || r.status === "rejected") return <span className="kc-word"><Sign kind={r.status === "approved" ? "ok" : "no"} size={18} />{REQ_STATUS[r.status]}</span>;
  return <>{r.status === "pending" && r.waitingFor ? `Waiting for ${(titles[r.waitingFor] ?? "approval").toLowerCase()}` : REQ_STATUS[r.status]}</>;
}

export function MyRequestsView({ requests, status, departments, items, issues, titles, waiting }: {
  requests: Request[]; status: string; departments: { id: number; name: string }[]; items: Item[]; issues: Issue[]; titles: Record<string, string>; /** wait for this person's decision, in Operations */ waiting: number;
}) {
  const got = (i: Issue) => (i.status === "issued" ? <span className="kc-word"><Icon name="warning-circle" size={18} />Say you have it</span> : i.status === "acknowledged" ? <span className="kc-word"><Sign kind="ok" size={18} />Received</span> : "Returned");
  return (
    <div>
      <PageHead title="Purchase requests"><NewRequest departments={departments} items={items} /></PageHead>
      {waiting > 0 && <p className="kc-warn mb-5"><Icon name="warning-circle" size={18} /><span>{waiting} {waiting === 1 ? "request waits" : "requests wait"} for your decision in Eternity Operations.</span></p>}
      <div className="space-y-9">
        <Records label="My requests" none="You have not asked for anything yet."
          filters={[{ key: "status", label: "Status", options: [{ value: "", label: "All" }, ...(["draft", "pending", "approved", "ordered", "rejected", "cancelled"] as ReqStatus[]).map((s) => ({ value: s, label: REQ_STATUS[s] }))], start: status || undefined }]}
          columns={[{ label: "Request", width: "14%" }, { label: "For" }, { label: "Department", width: "18%", wide: true }, { label: "Needed by", width: "13%" }, { label: "About", width: "12%", align: "right" }, { label: "Status", width: "20%" }]}
          rows={requests.map((r) => ({ id: r.id, name: r.reqNo ?? "Draft", href: `${BASE}/request/${r.id}`, tags: { status: r.status },
            cells: [r.reqNo ?? "Draft", r.purpose.slice(0, 80), r.deptName, fmtDay(r.neededBy), fmtMoney(r.estTotal), <span key="s"><ReqState r={r} titles={titles} /></span>] }))} />
        {issues.length > 0 && (
          <Records label="Issued to me" title="Issued to me" size={10}
            columns={[{ label: "Item" }, { label: "Quantity", width: "16%", align: "right" }, { label: "Issued", width: "16%" }, { label: "Number", width: "16%", wide: true }, { label: "Status", width: "20%" }]}
            rows={issues.map((i) => ({ id: i.id, name: i.itemName, cells: [i.itemName, `${i.qty} ${i.unit}`, fmtDay(i.issuedAt), i.issueNo, <span key="s">{got(i)}</span>],
              body: <Facts facts={[["Status", got(i)], ["Quantity", `${i.qty} ${i.unit}`], ["Issued", fmtDay(i.issuedAt)], ["Number", i.issueNo]]} />, foot: i.status === "issued" ? <IssueAck i={i} /> : undefined }))} />
        )}
      </div>
    </div>
  );
}

export const NoRequest = ({ title, back }: { title: string; back?: boolean }) => <div><PageHead title="Purchase requests" /><p className="w-fit rounded-[8px] bg-panel px-5 py-4">{title}</p>{back && <Btn className="mt-4" href={BASE}>My requests</Btn>}</div>;
