import Link from "next/link";
import { Table, td, linkCls, Status, Empty, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { claimRequest } from "@/app/(app)/tickets/actions";
import { fmtWhen, dueText, STATUS_LABEL, STATUS_TONE, DONE } from "@/lib/format";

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
export function TicketTable({ rows, agents, types, teams, empty, select, take, from }: { rows: Row[]; agents: Map<string, string>; types: Map<number, string>; teams: Map<number, string>; empty: React.ReactNode; select?: boolean; take?: boolean; from?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const q = from ? `?from=${encodeURIComponent(from)}` : "";
  // on phones each row is a card: subject first, then the other cells as a short wrapped line
  const cell = `${td} max-sm:inline-block max-sm:p-0! max-sm:pr-4! max-sm:pt-1! max-sm:align-top`;
  return (
    <Table cards head={[...(select ? [{ label: "" }] : []), { label: "Request" }, { label: "From" }, { label: "Type and team" }, { label: "Status" }, { label: "Time limit" }, { label: "Who has it" }]}>
      {rows.map((t) => {
        const done = DONE.includes(t.status);
        const replied = !t.first_response_at;
        const next = replied ? dueText(t.respond_due ?? t.respond_by, done) : dueText(t.resolve_due ?? t.resolve_by, done);
        return (
          <tr key={t.id} data-row className={`focus-within:bg-cx-raised max-sm:relative max-sm:block max-sm:px-4 max-sm:py-3 ${t.needs_attention && !done ? "bg-cx-warn/[0.06]" : ""}`}>
            {select && <td className={`${td} w-10 max-sm:absolute max-sm:right-2 max-sm:top-2 max-sm:p-2!`}><input type="checkbox" name="ids" value={t.id} form="bulk" aria-label={`Select ${t.ref}`} className="h-4 w-4 accent-cx-text max-sm:h-5 max-sm:w-5" /></td>}
            <td className={`${td} max-sm:block max-sm:p-0! ${select ? "max-sm:pr-10!" : ""}`}>
              <Link href={`/tickets/${t.id}${q}`} data-row-link className={`${linkCls} focus:outline-none focus-visible:underline`}>{t.subject}</Link>
              <div className="text-[12px] text-cx-muted"><span className="font-mono">{t.ref}</span>{t.priority === "urgent" || t.priority === "high" ? `, ${t.priority}` : ""}{t.needs_attention && !done ? ", new reply" : ""}{t.confidential ? ", confidential" : ""}</div>
            </td>
            <td className={cell}>{t.requester_name}<div className="text-[12px] text-cx-muted">{fmtWhen(t.created_at)}</div></td>
            <td className={cell}>{t.type_id ? types.get(t.type_id) ?? "" : <span className="text-cx-muted">No type</span>}<div className="text-[12px] text-cx-muted">{t.team_id ? teams.get(t.team_id) ?? "" : "No team"}</div></td>
            <td className={cell}><Status tone={STATUS_TONE[t.status] ?? "off"}>{STATUS_LABEL[t.status] ?? t.status}</Status></td>
            <td className={cell}>{next ? <span className={next.late ? "font-medium text-cx-bad" : "text-cx-text-2"}>{replied ? "Reply " : "Resolve "}{next.text}</span> : ""}</td>
            <td className={cell}>{t.assignee_id ? agents.get(t.assignee_id) ?? "Staff" : take && !done ? (
              <span data-take><ActionForm action={claimRequest} className="inline"><input type="hidden" name="id" value={t.id} /><Submit className={`${btnGhost} h-7 px-2 max-sm:h-9 max-sm:px-3`} pending="Taking">Take</Submit></ActionForm></span>
            ) : <span className="text-cx-muted">Nobody</span>}</td>
          </tr>
        );
      })}
    </Table>
  );
}
