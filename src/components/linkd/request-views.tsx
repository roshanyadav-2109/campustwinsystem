import { Btn, Tabs } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { FactBlocks, None, Records } from "@/components/student/record-list";

// Requests that reach the office from Eternity Desk (0590): the words for a status, the dates, and the list. The reply form is in request-forms.tsx.
export type ReqRow = {
  id: number; ref: string; subject: string; status: string; type: string | null; team: string | null;
  requester: string; requester_kind: string | null; needs_attention: boolean; last_at: string; due: string | null;
};
export type ReqList = { can: boolean; on?: boolean; unlinked?: boolean; teams?: string[]; rows?: ReqRow[]; has_more?: boolean; counts?: { open: number; attention: number } };

export const REQ_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting on requester", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };
export const MY_STATUS: Record<string, string> = { open: "Received", in_progress: "In progress", waiting: "Waiting on you", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };
export const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
export const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
export const showValue = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));

const over = (r: ReqRow) => r.status === "resolved" || r.status === "closed";
export const reqStatus = (r: { status: string; attention: boolean }) => (r.attention ? <span className="kc-word"><Icon name="warning-circle" size={18} />Needs a reply</span>
  : r.status === "resolved" ? <span className="kc-word"><Sign kind="ok" size={18} />Resolved</span> : REQ_STATUS[r.status] ?? r.status);

export function RequestList({ data, view, page }: { data: ReqList; view: string; page: number }) {
  if (!data.can) return <None>The office answers requests here. Your account does not have them.</None>;
  if (!data.on) return <None>{data.unlinked ? "This campus is not linked to Eternity Desk yet. The main admin links it in Settings, Campus links." : "Requests appear here once Eternity Desk is linked in Settings, Linked products."}</None>;
  const teams = data.teams ?? [], rows = data.rows ?? [], at = (n: number) => `/dashboard/requests?view=${view}${n ? `&page=${n}` : ""}`;
  if (!teams.length) return <None>No queues come here yet. The Desk admin chooses them in Eternity Desk, Settings, Linked products.</None>;
  return (
    <>
      <FactBlocks facts={[["Open", data.counts?.open ?? 0], ["Needs a reply", data.counts?.attention ?? 0], ["Queues", teams.join(", ")]]} />
      <Tabs label="Requests" items={[["open", "Open"], ["attention", "Needs a reply"], ["done", "Resolved"]].map(([k, label]) => ({ href: `/dashboard/requests?view=${k}`, label, active: view === k }))} />
      <Records art="all-done" key={`${view}-${page}`} label="Requests" size={50} none={view === "done" ? "No resolved requests yet." : "Nothing is waiting."}
        columns={[{ label: "Request" }, { label: "From", width: "18%" }, { label: "Type", width: "14%", wide: true }, { label: "Queue", width: "12%", wide: true }, { label: "Last change", width: "13%" }, { label: "Due", width: "13%" }, { label: "Status", width: "14%" }]}
        rows={rows.map((r) => ({ id: r.id, name: r.subject, href: `/dashboard/requests/${r.id}`,
          cells: [r.subject, `${r.requester}${r.requester_kind ? `, ${r.requester_kind}` : ""}`, r.type ?? "", r.team ?? "", when(r.last_at), when(r.due), <span key="s">{reqStatus({ status: r.status, attention: r.needs_attention && !over(r) })}</span>] }))} />
      {(page > 0 || data.has_more) && <div className="mt-4 flex gap-2">{page > 0 && <Btn size={28} href={at(page - 1)}>Newer</Btn>}{data.has_more && <Btn size={28} href={at(page + 1)}>Older</Btn>}</div>}
    </>
  );
}
