import Link from "next/link";
import { csmTicket, PRODUCT_NAME, STATUS_NAME, type TicketRow } from "@/lib/csm";
import { Section } from "@/components/console/ui";
import { CsmTicketReply, CsmTicketStatus } from "@/components/console/csm-ticket";

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const TONE: Record<string, string> = { open: "text-cx-text font-medium", in_progress: "text-[#0b57d0]", waiting: "text-amber-700", resolved: "text-cx-muted" };
const PRIO: Record<string, string> = { urgent: "text-red-700 font-medium", high: "text-amber-700", normal: "text-cx-muted", low: "text-cx-muted" };

/** Tickets from institutions, newest first; open ones on top. */
export function CsmTicketList({ rows, hrefFor, showInstitution = true }: { rows: TicketRow[]; hrefFor: (r: TicketRow) => string; showInstitution?: boolean }) {
  if (!rows.length) return <p className="px-5 py-6 text-[13px] text-cx-muted">No tickets.</p>;
  return (
    <ul className="divide-y divide-cx-line">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={hrefFor(r)} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-cx-hover">
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-cx-text">{r.title}</p>
              <p className="text-[12px] text-cx-muted">{r.ref}{showInstitution ? `, ${r.institution}` : ""}, {PRODUCT_NAME[r.product] ?? r.product}, {r.replies} {r.replies === 1 ? "reply" : "replies"}{r.created_by ? `, by ${r.created_by}` : ""}</p>
            </div>
            <div className="text-right">
              <p className={`text-[12.5px] ${TONE[r.status] ?? ""}`}>{STATUS_NAME[r.status] ?? r.status} <span className={PRIO[r.priority] ?? ""}>{r.priority !== "normal" ? `, ${r.priority}` : ""}</span></p>
              <p className="text-[12px] text-cx-muted">{when(r.updated_at)}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One ticket: what the institution wrote, what it attached, the conversation, and the answer box. */
export async function CsmTicketDetail({ email, id, back }: { email: string; id: number; back: string }) {
  const d = await csmTicket(email, id);
  if (!d.ticket) return <p className="text-[13.5px] text-cx-muted">{d.error ?? "Ticket not found."} <Link href={back} className="text-[#0b57d0] hover:underline">Back</Link></p>;
  const t = d.ticket;
  return (
    <div className="space-y-4">
      <p className="text-[13px]"><Link href={back} className="text-[#0b57d0] hover:underline">All tickets</Link></p>
      <Section title={t.title} desc={`${t.ref}, ${t.institution}, ${PRODUCT_NAME[t.product] ?? t.product}, ${t.priority} priority${t.created_by ? `, raised by ${t.created_by}` : ""}, ${when(t.created_at)}`}
        right={<CsmTicketStatus id={t.id} status={t.status} />}>
        {t.body ? <p className="whitespace-pre-wrap text-[13.5px] text-cx-text">{t.body}</p> : <p className="text-[13px] text-cx-muted">No description.</p>}
        {t.context != null && (
          <details className="mt-3">
            <summary className="cursor-pointer text-[12.5px] text-cx-muted">What was attached</summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-cx-bg p-3 text-[12px] text-cx-text-2">{JSON.stringify(t.context, null, 2)}</pre>
          </details>
        )}
      </Section>
      <Section title="Conversation" flush>
        <ul className="divide-y divide-cx-line">
          {(d.messages ?? []).length === 0 && <li className="px-5 py-4 text-[13px] text-cx-muted">No replies yet.</li>}
          {(d.messages ?? []).map((m) => (
            <li key={m.id} className="px-5 py-3">
              <p className="text-[12px] text-cx-muted"><span className={m.side === "eternity" ? "font-medium text-[#0b57d0]" : "font-medium text-cx-text"}>{m.by ?? (m.side === "eternity" ? "Eternity" : "Institution")}</span>, {when(m.at)}</p>
              <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-cx-text">{m.body}</p>
            </li>
          ))}
        </ul>
        <div className="border-t border-cx-line px-5 py-4"><CsmTicketReply id={t.id} /></div>
      </Section>
    </div>
  );
}
