import { notFound, redirect } from "next/navigation";
import { getOpsCtx as getItCtx } from "@/lib/context";
import { itDesk, itRpc, productLabel, STATUS_LABEL } from "@/lib/it";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { replyTicket, setTicketStatus } from "../actions";

export const metadata = { title: "Ticket" };
export const dynamic = "force-dynamic";

type Ticket = { id: number; ref: string; title: string; body: string; product: string; priority: string; status: string; created_at: string; created_by: string | null };
type Msg = { id: number; by: string | null; side: "institution" | "eternity"; body: string; at: string };
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getItCtx();
  if (!(await itDesk(ctx)).desk) redirect(ctx.itOnly ? "/it" : "/home");
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const r = await itRpc<{ ticket: Ticket; messages: Msg[] }>(ctx, "it_ticket_get", { p_org: ctx.orgId, p_id: Number(id) });
  if (r.missing) return <div className="max-w-[860px]"><PageHeader title="Ticket" /><Section><Empty>Not available yet.</Empty></Section></div>;
  if (r.error || !r.data?.ticket) return <div className="max-w-[860px]"><PageHeader title="Ticket" /><Section><Empty>{r.error ?? "Ticket not found."}</Empty></Section></div>;
  const t = r.data.ticket, msgs = r.data.messages ?? [];
  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader show title={t.title} sub={`${t.ref}, ${productLabel(t.product)}, ${t.priority}, opened ${when(t.created_at)}`}>
        <Status tone={t.status === "waiting" ? "warn" : t.status === "resolved" ? "off" : "ok"}>{STATUS_LABEL[t.status] ?? t.status}</Status>
        <ActionForm action={setTicketStatus}>
          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value={t.status === "resolved" ? "open" : "resolved"} />
          <Submit className={btnGhost} pending="Saving">{t.status === "resolved" ? "Reopen" : "Mark resolved"}</Submit>
        </ActionForm>
      </PageHeader>
      <Section><p className="whitespace-pre-wrap text-[13.5px] text-cx-text">{t.body}</p></Section>
      {msgs.map((m) => (
        <Section key={m.id}>
          <p className="text-[12.5px] text-cx-muted">{m.side === "eternity" ? "Eternity" : m.by ?? "Your institution"}, {when(m.at)}</p>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-cx-text">{m.body}</p>
        </Section>
      ))}
      {t.status !== "resolved" && (
        <Section title="Reply">
          <ActionForm action={replyTicket} reset className="grid gap-3">
            <input type="hidden" name="id" value={t.id} />
            <div><label className={labelCls} htmlFor="r-body">Your reply</label><textarea id="r-body" name="body" required rows={4} maxLength={5000} className={inputCls} /></div>
            <div><Submit className={btnPrimary} pending="Sending">Send</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
