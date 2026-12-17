import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { CHANNEL_NAME, OUTBOX_STATUS, OUTBOX_WHY, SEND_NOTE_DEMO, SEND_NOTE_LIVE } from "@/lib/channels";
import { Section, Table, td, Empty, linkCls, btnGhost } from "@/components/ui";

export const metadata = { title: "Sent and waiting" };
export const dynamic = "force-dynamic";

type O = { id: number; lead_id: number | null; lead_no: string | null; full_name: string | null; channel: string; to_addr: string; subject: string | null; status: string; why: string; created_at: string };

// The outbox: every message made here, with where it stands. Nothing is sent from this product itself.
export default async function Outbox({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const ctx = await requireHead();
  const batch = (await searchParams).batch;
  const b = batch && /^[0-9a-f-]{36}$/i.test(batch) ? batch : null;
  const { data } = await loose(ctx.db).rpc("outbox_list", { p_org: ctx.org.id, p_batch: b });
  const rows = (data ?? []) as O[];
  const demo = rows.some((r) => r.status === "demo_not_sent");
  return (
    <div className="space-y-4">
      <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">{demo ? SEND_NOTE_DEMO : SEND_NOTE_LIVE}</p>
      {b && <p className="text-[13px]"><span className="text-cx-muted">Showing one batch. </span><Link href="/messages/outbox" className={btnGhost}>Show all</Link></p>}
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "To" }, { label: "Channel" }, { label: "Message" }, { label: "How" }, { label: "Status" }, { label: "Made" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.lead_id ? <Link href={`/leads/${r.lead_id}`} className={linkCls}>{r.full_name}</Link> : "Applicant"}<span className="block text-[12.5px] text-cx-muted">{r.to_addr}</span></td>
                <td className={td}>{CHANNEL_NAME[r.channel] ?? r.channel}</td>
                <td className={`${td} max-w-[280px] truncate`}>{r.subject ?? ""}</td>
                <td className={td}>{OUTBOX_WHY[r.why] ?? r.why}</td>
                <td className={td}>{OUTBOX_STATUS[r.status] ?? r.status}</td>
                <td className={`${td} whitespace-nowrap`}>{when(r.created_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing here yet.</Empty>}
      </Section>
    </div>
  );
}
