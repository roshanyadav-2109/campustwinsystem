import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

// LINK-D (0590): read-only parts of the Requests inbox and My requests in CampusTwin. The forms are in request-forms.tsx.
export type ReqRow = {
  id: number; ref: string; subject: string; status: string; type: string | null; team: string | null;
  requester: string; requester_kind: string | null; needs_attention: boolean; last_at: string; due: string | null;
};
export type ReqList = { can: boolean; on?: boolean; unlinked?: boolean; teams?: string[]; rows?: ReqRow[]; has_more?: boolean; counts?: { open: number; attention: number } };
export type Msg = { id: number; name: string; body: string; at: string; mine: boolean; staff: boolean };

export const REQ_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting on requester", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };
export const MY_STATUS: Record<string, string> = { open: "Received", in_progress: "In progress", waiting: "Waiting on you", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };
export const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
export const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
export const showValue = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));

export function RequestList({ data, view, page }: { data: ReqList; view: string; page: number }) {
  if (!data.can) return <p className="text-[14px] text-ink-500">Requests from Eternity Desk are answered here by the office. You do not have access to them.</p>;
  if (!data.on && data.unlinked) return <p className="text-[14px] text-ink-500">This campus is not linked to an Eternity Desk organisation yet, so requests cannot reach it. The main admin of the institution links it in Settings, Campus links.</p>;
  if (!data.on) return <p className="text-[14px] text-ink-500">When your institution also uses Eternity Desk and switches on the link (Settings, Linked products), requests for your office appear here.</p>;
  const rows = data.rows ?? [];
  const tabs: [string, string][] = [["open", `Open (${data.counts?.open ?? 0})`], ["attention", `Needs a reply (${data.counts?.attention ?? 0})`], ["done", "Resolved"]];
  return (
    <div className="max-w-4xl space-y-4">
      <nav className="flex flex-wrap gap-1.5" aria-label="Request views">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`/dashboard/requests?view=${k}`} aria-current={view === k ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[13px] ${view === k ? "bg-panel font-medium text-ink-900" : "text-ink-500 hover:text-ink-900"}`}>{label}</Link>
        ))}
      </nav>
      <Card>
        <CardHeader title="Requests from Eternity Desk" />
        {(data.teams ?? []).length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">The Desk admin has not chosen which Desk queues come here yet (Eternity Desk, Settings, Linked products).</p></CardBody>
        ) : rows.length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">{view === "done" ? "No resolved requests yet." : "Nothing waiting. New requests appear here."}</p></CardBody>
        ) : (
          <ul className="divide-y divide-hair">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0 max-w-xl">
                  <Link href={`/dashboard/requests/${r.id}`} className="text-[14px] font-medium text-[#2a5ee0] hover:underline">{r.subject}</Link>
                  <p className="mt-0.5 text-[12.5px] text-ink-500">{r.ref} {r.requester}{r.requester_kind ? ` (${r.requester_kind})` : ""}{r.type ? ` ${r.type}` : ""}{r.team ? ` ${r.team}` : ""}</p>
                </div>
                <div className="text-right">
                  <p className={`text-[13px] ${r.needs_attention && r.status !== "resolved" && r.status !== "closed" ? "font-medium text-down" : "text-ink-700"}`}>
                    {r.needs_attention && r.status !== "resolved" && r.status !== "closed" ? "Needs a reply" : REQ_STATUS[r.status] ?? r.status}
                  </p>
                  <p className="mt-0.5 text-[12px] text-ink-500">{when(r.last_at)}{r.due ? ` due ${when(r.due)}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {(data.teams ?? []).length > 0 && <CardBody className="pt-0"><p className="text-[12.5px] text-ink-500">Desk queues sent here: {(data.teams ?? []).join(", ")}. Confidential and statutory cases stay in Desk.</p></CardBody>}
      </Card>
      {(page > 0 || data.has_more) && (
        <div className="flex gap-3 text-[13px]">
          {page > 0 && <Link className="text-[#2a5ee0] hover:underline" href={`/dashboard/requests?view=${view}&page=${page - 1}`}>Newer</Link>}
          {data.has_more && <Link className="text-[#2a5ee0] hover:underline" href={`/dashboard/requests?view=${view}&page=${page + 1}`}>Older</Link>}
        </div>
      )}
    </div>
  );
}

export function Thread({ first, firstName, firstAt, messages }: { first: string | null; firstName: string; firstAt: string; messages: Msg[] }) {
  return (
    <Card>
      <CardHeader title="Conversation" />
      <ul className="divide-y divide-hair">
        {first && <li className="px-4 py-3"><p className="text-[12.5px] text-ink-500">{firstName} {when(firstAt)}</p><p className="mt-1 whitespace-pre-wrap text-[14px] text-ink-900">{first}</p></li>}
        {messages.map((m) => (
          <li key={m.id} className={`px-4 py-3 ${m.staff ? "bg-panel" : ""}`}>
            <p className="text-[12.5px] text-ink-500">{m.mine ? "You" : m.name} {when(m.at)}</p>
            <p className="mt-1 whitespace-pre-wrap text-[14px] text-ink-900">{m.body}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Answers({ answers }: { answers: { label: string; value: unknown }[] }) {
  if (!answers.length) return null;
  return (
    <dl className="grid gap-x-4 gap-y-1 text-[13.5px] sm:grid-cols-[180px_1fr]">
      {answers.map((a, i) => <div key={i} className="contents"><dt className="text-ink-500">{a.label}</dt><dd className="text-ink-900">{showValue(a.value) || "-"}</dd></div>)}
    </dl>
  );
}
