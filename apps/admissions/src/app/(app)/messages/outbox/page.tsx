import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { CHANNELS, CHANNEL_NAME, OUTBOX_STATUS, OUTBOX_WHY, SEND_NOTE_DEMO, SEND_NOTE_LIVE } from "@/lib/channels";
import { Section, Table, td, tdHide, Empty, linkCls, btnGhost, Status } from "@/components/ui";
import { Student } from "@/components/people";
import { SourceMark } from "@/components/dash/marks";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { ActionForm, Submit } from "@/components/action-form";
import { releaseWaiting, retryMessage } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneOutbox } from "@/phone/messages/outbox";

export const metadata = { title: "Sent and waiting" };
export const dynamic = "force-dynamic";

type O = { id: number; lead_id: number | null; lead_no: string | null; full_name: string | null; channel: string; to_addr: string; subject: string | null; status: string; why: string;
  created_at: string; error: string | null; sent_at: string | null; delivered_at: string | null; read_at: string | null; attempts: number; provider: string | null };
const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { sent: "ok", delivered: "ok", read: "ok", queued: "warn", sending: "warn", waiting_sender: "off", demo_not_sent: "off", failed: "bad", cancelled: "off" };
const KIND: Record<string, string> = { email: "email", sms: "phone", whatsapp: "whatsapp" };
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
  const release = !demo && (counts.waiting_sender ?? 0) > 0 && waiting.length > 0;
  const status = (x: O) => <Status tone={TONE[x.status] ?? "off"}>{OUTBOX_STATUS[x.status] ?? x.status}</Status>;
  const retry = (x: O) => x.status === "failed" && <ActionForm action={retryMessage}><input type="hidden" name="id" value={x.id} /><Submit className={btnGhost} pending="Queuing">Retry</Submit></ActionForm>;
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <p role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md bg-[#f2f5ff] px-4 py-2.5 text-[13.5px] text-cx-text">
        {demo ? SEND_NOTE_DEMO : SEND_NOTE_LIVE} <Link href="/settings/connectors" className={linkCls}>Connect your accounts</Link>
      </p>
      {release && (
        <div className="flex flex-wrap items-center gap-2.5 text-[13.5px] text-cx-text-2">
          <span>{counts.waiting_sender} made before a provider was on</span>
          {waiting.map(([c, l]) => (
            <ActionForm key={c} action={releaseWaiting}><input type="hidden" name="channel" value={c} /><Submit className={btnGhost} pending="Sending">Send waiting {l}</Submit></ActionForm>
          ))}
        </div>
      )}
      <div>
        <Filters>
          <FilterBox name="status" label="Status" icon="pulse" value={st ?? ""} options={FILTERS.map(([k, l]): [string, string] => [k, k ? `${l}${counts[k] ? ` (${counts[k]})` : ""}` : "All statuses"])} />
          {b && <Link href="/messages/outbox" className={btnGhost}>Show every batch</Link>}
        </Filters>
        {phone && rows.length ? (
          <PhoneOutbox rows={rows.map((x) => ({ id: x.id, href: x.lead_id ? `/leads/${x.lead_id}` : undefined, name: x.full_name ?? "Applicant", kind: KIND[x.channel] ?? "other", when: when(x.created_at), status: status(x), error: x.error, retry: retry(x) }))} />
        ) : <Section className="pt-4" flush>
          {rows.length ? (
            <Table head={[{ label: "To" }, { label: "Channel", hide: true }, { label: "Message", hide: true }, { label: "How", hide: true }, { label: "Status" }, { label: "Made", hide: true }, { label: <span className="sr-only">Again</span>, right: true }]}>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td className={`${td} max-w-[170px] md:max-w-[240px]`}><Student href={x.lead_id ? `/leads/${x.lead_id}` : undefined} name={x.full_name ?? "Applicant"} small={x.to_addr} /></td>
                  <td className={tdHide}><span className="flex items-center gap-2.5"><SourceMark kind={KIND[x.channel] ?? "other"} />{CHANNEL_NAME[x.channel] ?? x.channel}</span>{x.provider && <span className="block text-[12.5px] text-cx-muted">{x.provider}</span>}</td>
                  <td className={`${tdHide} max-w-[240px] truncate`}>{x.subject ?? ""}</td>
                  <td className={tdHide}>{OUTBOX_WHY[x.why] ?? x.why}</td>
                  <td className={td}>
                    {status(x)}
                    {x.error && <span className="mt-0.5 block max-w-[240px] text-[12px] text-cx-muted">{x.error}</span>}
                  </td>
                  <td className={`${tdHide} whitespace-nowrap`}>{when(x.created_at)}{x.sent_at && <span className="block text-[12px] text-cx-muted">Sent {when(x.sent_at)}</span>}</td>
                  <td className={`${td} text-right`}>{retry(x)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Nothing here yet</Empty>}
        </Section>}
      </div>
    </div>
  );
}
