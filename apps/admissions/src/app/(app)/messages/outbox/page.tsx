import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { CHANNELS, CHANNEL_NAME, OUTBOX_STATUS, OUTBOX_WHY, SEND_NOTE_DEMO, SEND_NOTE_LIVE } from "@/lib/channels";
import { Section, Table, td, Empty, linkCls, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { releaseWaiting, retryMessage } from "../actions";

export const metadata = { title: "Sent and waiting" };
export const dynamic = "force-dynamic";

type O = { id: number; lead_id: number | null; lead_no: string | null; full_name: string | null; channel: string; to_addr: string; subject: string | null; status: string; why: string;
  created_at: string; error: string | null; sent_at: string | null; delivered_at: string | null; read_at: string | null; attempts: number; provider: string | null };
const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { sent: "ok", delivered: "ok", read: "ok", queued: "warn", sending: "warn", waiting_sender: "off", demo_not_sent: "off", failed: "bad", cancelled: "off" };
const FILTERS: [string, string][] = [["", "All"], ["waiting_sender", "Waiting for a provider"], ["queued", "Going out"], ["sent", "Sent"], ["delivered", "Delivered"], ["failed", "Failed"]];

// The outbox: every message made here and where it stands; sent through the institution's own providers (Settings, Connectors).
export default async function Outbox({ searchParams }: { searchParams: Promise<{ batch?: string; status?: string }> }) {
  const ctx = await requireHead();
  const sp = await searchParams;
  const b = sp.batch && /^[0-9a-f-]{36}$/i.test(sp.batch) ? sp.batch : null;
  const st = FILTERS.some(([k]) => k && k === sp.status) ? sp.status! : null;
  const db = loose(ctx.db);
  const [{ data }, { data: ready }, { data: stats }] = await Promise.all([
    db.rpc("outbox_list", { p_org: ctx.org.id, p_batch: b, p_status: st }),
    db.rpc("sender_ready", { p_org: ctx.org.id }),
    db.rpc("sender_stats", { p_org: ctx.org.id }),
  ]);
  const rows = (data ?? []) as O[];
  const r = (ready ?? {}) as Record<string, boolean>;
  const counts = (stats ?? {}) as Record<string, number>;
  const demo = !!r.demo || rows.some((x) => x.status === "demo_not_sent");
  const waiting = CHANNELS.filter(([c]) => r[c]).map(([c, l]) => [c, l] as const);
  return (
    <div className="space-y-4">
      <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
        {demo ? SEND_NOTE_DEMO : SEND_NOTE_LIVE} <Link href="/settings/connectors" className={linkCls}>Connect your accounts</Link>
      </p>
      {!demo && (counts.waiting_sender ?? 0) > 0 && waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-cx-text-2">
          <span>{counts.waiting_sender} made before a provider was on.</span>
          {waiting.map(([c, l]) => (
            <ActionForm key={c} action={releaseWaiting}><input type="hidden" name="channel" value={c} /><Submit className={btnGhost} pending="Sending">Send waiting {l}</Submit></ActionForm>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-[13px]">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={k ? `/messages/outbox?status=${k}` : "/messages/outbox"} className={`rounded-md border px-2.5 py-1 ${(st ?? "") === k ? "border-cx-text text-cx-text" : "border-cx-line text-cx-muted"}`}>
            {l}{k && counts[k] ? ` ${counts[k]}` : ""}
          </Link>
        ))}
        {b && <Link href="/messages/outbox" className={btnGhost}>Show every batch</Link>}
      </div>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "To" }, { label: "Channel" }, { label: "Message" }, { label: "How" }, { label: "Status" }, { label: "Made" }]}>
            {rows.map((x) => (
              <tr key={x.id} className="align-top">
                <td className={td}>{x.lead_id ? <Link href={`/leads/${x.lead_id}`} className={linkCls}>{x.full_name}</Link> : "Applicant"}<span className="block text-[12.5px] text-cx-muted">{x.to_addr}</span></td>
                <td className={td}>{CHANNEL_NAME[x.channel] ?? x.channel}{x.provider && <span className="block text-[12.5px] text-cx-muted">{x.provider}</span>}</td>
                <td className={`${td} max-w-[260px] truncate`}>{x.subject ?? ""}</td>
                <td className={td}>{OUTBOX_WHY[x.why] ?? x.why}</td>
                <td className={td}>
                  <Status tone={TONE[x.status] ?? "off"}>{OUTBOX_STATUS[x.status] ?? x.status}</Status>
                  {x.error && <span className="mt-0.5 block max-w-[260px] text-[12px] text-cx-muted">{x.error}</span>}
                  {x.status === "failed" && (
                    <ActionForm action={retryMessage}><input type="hidden" name="id" value={x.id} /><Submit className={btnQuiet} pending="Queuing">Try again</Submit></ActionForm>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap`}>{when(x.created_at)}{x.sent_at && <span className="block text-[12px] text-cx-muted">Sent {when(x.sent_at)}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing here yet.</Empty>}
      </Section>
    </div>
  );
}
