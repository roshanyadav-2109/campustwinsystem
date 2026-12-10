import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx as getItCtx } from "@/lib/context";
import { itDesk, itRpc, productLabel, STATUS_LABEL } from "@/lib/it";
import { PageHeader, Section, Table, td, Empty, Status, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Tickets to Eternity" };
export const dynamic = "force-dynamic";

type Row = { id: number; ref: string; title: string; product: string; priority: string; status: string; updated_at: string; replies: number; waiting_on_you: boolean };
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export default async function Tickets() {
  const ctx = await getItCtx();
  if (!(await itDesk(ctx)).desk) redirect(ctx.itOnly ? "/it" : "/home");
  const r = await itRpc<{ rows: Row[] }>(ctx, "it_ticket_list", { p_org: ctx.orgId });
  const rows = r.data?.rows ?? [];
  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Tickets to Eternity" sub="Ask Eternity for help. Replies show here.">
        {!r.missing && <Link href="/it/tickets/new" className={btnPrimary}>New ticket</Link>}
      </PageHeader>
      <Section flush>
        {r.missing ? <Empty>Not available yet.</Empty> : r.error ? <Empty>{r.error}</Empty> : rows.length ? (
          <Table head={[{ label: "Ticket" }, { label: "Product" }, { label: "Status" }, { label: "Replies", right: true }, { label: "Updated" }]}>
            {rows.map((t) => (
              <tr key={t.id}>
                <td className={td}><Link href={`/it/tickets/${t.id}`} className={linkCls}>{t.title}</Link><span className="block text-[12px] text-cx-faint">{t.ref} · {t.priority}</span></td>
                <td className={td}>{productLabel(t.product)}</td>
                <td className={td}><Status tone={t.waiting_on_you ? "warn" : t.status === "resolved" ? "off" : "ok"}>{STATUS_LABEL[t.status] ?? t.status}</Status></td>
                <td className={`${td} text-right tabular-nums`}>{t.replies}</td>
                <td className={td}>{when(t.updated_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No tickets yet.</Empty>}
      </Section>
    </div>
  );
}
