import Link from "next/link";
import { Table, td, linkCls, Status, Empty, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { claimRequest } from "@/app/(app)/tickets/actions";
import { fmtWhen, dueText, STATUS_LABEL, STATUS_TONE, PRIORITY_LABEL, DONE } from "@/lib/format";

export type Row = {
  id: number; ref: string; subject: string; kind: string; priority: string; status: string;
  requester_name: string; assignee_id: string | null; team_id: number | null; type_id: number | null;
  respond_by: string | null; resolve_by: string | null; respond_due?: string | null; resolve_due?: string | null;
  first_response_at: string | null; created_at: string; needs_attention?: boolean; confidential?: boolean; tags?: string[];
};
export const ROW_COLS = "id, ref, subject, kind, priority, status, requester_name, assignee_id, team_id, type_id, respond_by, resolve_by, respond_due, resolve_due, first_response_at, created_at, needs_attention, confidential, tags";

// The queue as a table: reference and subject, who raised it, which type and team, where it stands, the deadline that matters next, who has it.
// `select`: a tick box per row for the bulk bar (form "bulk"). `take`: a one-click Take on rows nobody has. `from`: the view the
// list came from, so the request page can offer the next one in the same queue.
export function TicketTable({ rows, agents, types, teams, empty, select, take, from }: { rows: Row[]; agents: Map<string, string>; types: Map<number, string>; teams: Map<number, string>; empty: string; select?: boolean; take?: boolean; from?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const q = from ? `?from=${encodeURIComponent(from)}` : "";
  return (
    <Table head={[...(select ? [{ label: "Select" }] : []), { label: "Request" }, { label: "From" }, { label: "Type and team" }, { label: "Status" }, { label: "Deadline" }, { label: "With" }]}>
      {rows.map((t) => {
        const done = DONE.includes(t.status);
        const replied = !t.first_response_at;
        const next = replied ? dueText(t.respond_due ?? t.respond_by, done) : dueText(t.resolve_due ?? t.resolve_by, done);
        return (
          <tr key={t.id} className={t.needs_attention && !done ? "bg-cx-warn/[0.06]" : ""}>
            {select && <td className={`${td} w-10`}><input type="checkbox" name="ids" value={t.id} form="bulk" aria-label={`Select ${t.ref}`} className="h-4 w-4 accent-cx-text" /></td>}
            <td className={td}>
              <Link href={`/tickets/${t.id}${q}`} className={linkCls}>{t.subject}</Link>
              <div className="text-[12px] text-cx-muted"><span className="font-mono">{t.ref}</span>, {PRIORITY_LABEL[t.priority]?.toLowerCase()} priority{t.needs_attention && !done ? ", requester replied" : ""}{t.confidential ? ", confidential" : ""}</div>
            </td>
            <td className={td}>{t.requester_name}<div className="text-[12px] text-cx-muted">{fmtWhen(t.created_at)}</div></td>
            <td className={td}>{t.type_id ? types.get(t.type_id) ?? "" : <span className="text-cx-muted">Not typed</span>}<div className="text-[12px] text-cx-muted">{t.team_id ? teams.get(t.team_id) ?? "" : "No team"}</div></td>
            <td className={td}><Status tone={STATUS_TONE[t.status] ?? "off"}>{STATUS_LABEL[t.status] ?? t.status}</Status></td>
            <td className={td}>{next ? <span className={next.late ? "font-medium text-cx-bad" : "text-cx-text-2"}>{replied ? "Reply " : "Resolve "}{next.text}</span> : ""}</td>
            <td className={td}>{t.assignee_id ? agents.get(t.assignee_id) ?? "Agent" : take && !done ? (
              <ActionForm action={claimRequest} className="inline"><input type="hidden" name="id" value={t.id} /><Submit className={`${btnGhost} h-7 px-2`} pending="Taking">Take</Submit></ActionForm>
            ) : <span className="text-cx-muted">Nobody</span>}</td>
          </tr>
        );
      })}
    </Table>
  );
}
