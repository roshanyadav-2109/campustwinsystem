import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/it";
import { FactBlocks, None, PanelButton } from "@/components/student/record-list";
import { Line, State } from "@/components/student/records";
import { SettingsHead } from "@/components/settings/kit";
import { TicketReply, TicketStatusButton } from "@/components/it/tickets";

type Msg = { id: number; by: string | null; side: "institution" | "eternity"; body: string; at: string };
type Ticket = { id: number; ref: string; title: string; body: string; product: string; priority: string; status: string; context: unknown; created_at: string; created_by: string | null };
const BACK = { href: "/dashboard/it/tickets", label: "Tickets" };
const PRIORITY: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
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
  if (!d.ticket) return <><SettingsHead title="Ticket" back={BACK} /><Line bad>{d.error ?? "Ticket not found."}</Line></>;
  const t = d.ticket;
  const messages = d.messages ?? [];
  return (
    <div>
      <SettingsHead title={t.title} back={BACK} actions={<TicketStatusButton id={t.id} resolved={t.status === "resolved"} />} />
      <FactBlocks facts={[["Status", <State key="s" kind={t.status === "resolved" ? "ok" : t.status === "waiting" ? "act" : "word"} word={STATUS_LABEL[t.status] ?? t.status} full />], ["Number", t.ref], ["About", PRODUCT_LABEL[t.product] ?? t.product], ["Priority", PRIORITY[t.priority] ?? t.priority], ["Asked by", t.created_by], ["On", when(t.created_at)]]} />
      <div className="mt-8 lg:max-w-[760px]">
        {t.body && <p className="whitespace-pre-wrap text-[14px] text-ink-900">{t.body}</p>}
        {t.context != null && <div className="mt-3"><PanelButton kind="quiet" label="What was attached"><pre className="overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-panel p-4 text-[12.5px]">{JSON.stringify(t.context, null, 2)}</pre></PanelButton></div>}
        <h2 className="t-h2 mb-3 mt-8 text-ink-900">Replies</h2>
        {messages.length === 0 ? <None>No replies yet. Eternity answers here.</None> : (
          <ol className="grid gap-2">{messages.map((m) => (
            <li key={m.id} className={`rounded-[8px] px-[18px] py-3.5 ${m.side === "eternity" ? "kc-sec bg-[#f4f4f4]" : "bg-panel"}`}>
              <p className="flex flex-wrap items-baseline gap-x-3"><b className="font-semibold text-ink-900">{m.by ?? (m.side === "eternity" ? "Eternity" : "You")}</b><span className="text-[12.5px]">{m.side === "eternity" && m.by ? "Eternity, " : ""}{when(m.at)}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-[14px] text-ink-900">{m.body}</p>
            </li>
          ))}</ol>
        )}
        <div className="mt-6"><TicketReply id={t.id} /></div>
      </div>
    </div>
  );
}
