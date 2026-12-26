import { notFound } from "next/navigation";
import { requireIt } from "@/lib/context";
import { itRpc, PRODUCT_NAME, STATUS_NAME, type TicketFull } from "@/lib/it";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { replyTicket, setTicketStatus } from "../../actions";

export const metadata = { title: "Ask Eternity" };
export const dynamic = "force-dynamic";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireIt();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const r = await itRpc<TicketFull>(ctx, "it_ticket_get", { p_org: ctx.org.id, p_id: id });
  if (r.missing) return <div className="space-y-4"><PageHeader title="Ask Eternity" /><Section><Empty>Not available yet.</Empty></Section></div>;
  if (r.error || !r.data) return <div className="space-y-4"><PageHeader title="Ask Eternity" /><Section><p role="alert" className="text-[13.5px] text-cx-bad">{r.error ?? "This question is no longer here."}</p></Section></div>;
  const { ticket: t, messages } = r.data;
  const resolved = t.status === "resolved";
  return (
    <div className="max-w-[820px] space-y-4">
      <PageHeader back={{ href: "/it/tickets", label: "Ask Eternity" }} title={t.title} sub={`${t.ref}, ${PRODUCT_NAME[t.product] ?? t.product}, ${t.priority}, sent ${fmtWhen(t.created_at)}${t.created_by ? ` by ${t.created_by}` : ""}`}>
        <ActionForm action={setTicketStatus}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="status" value={resolved ? "open" : "resolved"} />
          <Submit className={btnGhost} pending="Saving">{resolved ? "Open again" : "Mark resolved"}</Submit>
        </ActionForm>
      </PageHeader>
      <p><Status tone={t.status === "waiting" ? "warn" : resolved ? "off" : "ok"}>{STATUS_NAME[t.status] ?? t.status}</Status></p>
      <Section>
        <p className="whitespace-pre-wrap text-[14px] leading-6 text-cx-text">{t.body}</p>
      </Section>
      <Section title="Replies" flush>
        {messages.length ? (
          <ul className="divide-y divide-cx-line">
            {messages.map((m) => (
              <li key={m.id} className="px-5 py-3">
                <p className="text-[12.5px] text-cx-muted">{m.side === "eternity" ? "Eternity support" : (m.by ?? "Your institution")}, {fmtWhen(m.at)}</p>
                <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-cx-text">{m.body}</p>
              </li>
            ))}
          </ul>
        ) : <Empty>No replies yet.</Empty>}
      </Section>
      <Section title="Reply">
        <ActionForm action={replyTicket} className="space-y-3">
          <input type="hidden" name="id" value={t.id} />
          <div>
            <label htmlFor="r-body" className={labelCls}>Your reply<span className="text-cx-bad" aria-hidden="true"> *</span></label>
            <textarea id="r-body" name="body" required rows={4} maxLength={8000} className={inputCls} />
          </div>
          <Submit className={btnPrimary} pending="Sending">Send reply</Submit>
        </ActionForm>
      </Section>
    </div>
  );
}
