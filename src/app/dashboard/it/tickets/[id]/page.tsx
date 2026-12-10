import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/it";
import { Card, CardBody } from "@/components/ui/card";
import { TicketReply, TicketStatusButton } from "@/components/it/tickets";

type Msg = { id: number; by: string | null; side: "institution" | "eternity"; body: string; at: string };
type Ticket = { id: number; ref: string; title: string; body: string; product: string; priority: string; status: string; context: unknown; created_at: string; created_by: string | null };
const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

// One ticket (0972): the conversation with Eternity, both ways.
export default async function ItTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/it/tickets");
  if (denied) return denied;
  const ctx = await getItContext();
  if (!ctx) return null;
  const { id } = await params;
  const { data } = await (await createClient()).rpc("it_ticket_get" as never, { p_org: ctx.org, p_id: Number(id) || 0 } as never);
  const d = (data ?? {}) as { ticket?: Ticket; messages?: Msg[]; error?: string };
  if (!d.ticket) return <p className="text-[14px] text-down">{d.error ?? "Ticket not found."}</p>;
  const t = d.ticket;
  return (
    <div className="space-y-3">
      <Card>
        <CardBody>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-ink-900">{t.title}</p>
              <p className="text-[12.5px] text-ink-500">{t.ref}, {PRODUCT_LABEL[t.product] ?? t.product}, {t.priority} priority{t.created_by ? `, raised by ${t.created_by}` : ""}, {when(t.created_at)}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className={t.status === "waiting" ? "text-[13px] font-medium text-down" : "text-[13px] text-ink-700"}>{STATUS_LABEL[t.status] ?? t.status}</span>
              <TicketStatusButton id={t.id} resolved={t.status === "resolved"} />
            </div>
          </div>
          {t.body && <p className="mt-3 whitespace-pre-wrap text-[14px] text-ink-900">{t.body}</p>}
          {t.context != null && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[12.5px] text-ink-500">What was attached</summary>
              <pre className="mt-2 max-h-60 overflow-auto rounded-[6px] bg-[#f4f5f5] p-3 text-[12px] text-ink-700">{JSON.stringify(t.context, null, 2)}</pre>
            </details>
          )}
        </CardBody>
      </Card>
      <Card>
        <ul className="divide-y divide-hair">
          {(d.messages ?? []).length === 0 && <li className="px-5 py-4 text-[13.5px] text-ink-500">No replies yet. Eternity will answer here.</li>}
          {(d.messages ?? []).map((m) => (
            <li key={m.id} className="px-5 py-3">
              <p className="text-[12.5px] text-ink-500"><span className={m.side === "eternity" ? "font-medium text-[#2a5ee0]" : "font-medium text-ink-900"}>{m.side === "eternity" ? (m.by ?? "Eternity") : (m.by ?? "You")}</span>, {when(m.at)}</p>
              <p className="mt-1 whitespace-pre-wrap text-[14px] text-ink-900">{m.body}</p>
            </li>
          ))}
        </ul>
        <CardBody><TicketReply id={t.id} /></CardBody>
      </Card>
    </div>
  );
}
