import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc, PRODUCT_NAME, STATUS_NAME, type TicketRow } from "@/lib/it";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, Status, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Ask Eternity" };
export const dynamic = "force-dynamic";

export default async function Tickets() {
  const ctx = await requireIt();
  const r = await itRpc<{ rows: TicketRow[] }>(ctx, "it_ticket_list", { p_org: ctx.org.id });
  const rows = r.data?.rows ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Ask Eternity" back={ctx.itOnly ? undefined : { href: "/settings", label: "Settings" }}>
        {!r.missing && <Link href="/it/tickets/new" className={btnPrimary}>Ask a question</Link>}
      </PageHeader>
      <Section flush>
        {r.missing ? <Empty>Not available yet.</Empty>
          : r.error ? <p role="alert" className="px-5 py-4 text-[13.5px] text-cx-bad">{r.error}</p>
          : !rows.length ? <Empty>No questions yet.</Empty>
          : (
            <Table head={[{ label: "Question" }, { label: "Product" }, { label: "Status" }, { label: "Replies", right: true }, { label: "Updated" }]}>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className={td}><Link href={`/it/tickets/${t.id}`} className={linkCls}>{t.title}</Link><span className="block text-[12.5px] text-cx-muted">{t.ref}, {t.priority}</span></td>
                  <td className={td}>{PRODUCT_NAME[t.product] ?? t.product}</td>
                  <td className={td}><Status tone={t.waiting_on_you ? "warn" : t.status === "resolved" ? "off" : "ok"}>{STATUS_NAME[t.status] ?? t.status}</Status></td>
                  <td className={`${td} text-right tabular-nums`}>{t.replies}</td>
                  <td className={td}>{fmtWhen(t.updated_at)}</td>
                </tr>
              ))}
            </Table>
          )}
      </Section>
    </div>
  );
}
