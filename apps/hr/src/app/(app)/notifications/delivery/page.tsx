import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { providerList } from "@/lib/notify";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveDelivery, sendQueued } from "../actions";

export const metadata = { title: "Email and WhatsApp" };
export const dynamic = "force-dynamic";

type Summary = { counts: Record<string, number>; recent: { id: number; channel: string; status: string; subject: string; to: string; address: string; provider: string | null; at: string; error: string | null }[] };
const TONE = { queued: "warn", sending: "warn", sent: "ok", failed: "bad" } as const;

export default async function Delivery() {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) redirect("/notifications");
  const db = loose(ctx.db);
  const [cfg, sum] = await Promise.all([db.rpc("notify_get", { p_org: ctx.org.id }), db.rpc("outbox_summary", { p_org: ctx.org.id })]);
  const c = (cfg.data ?? { provider: "off", email_on: true, whatsapp_on: false }) as { provider: string; email_on: boolean; whatsapp_on: boolean };
  const s = (sum.data ?? { counts: {}, recent: [] }) as Summary;
  const on = c.provider !== "off";

  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="Email and WhatsApp" sub={<Link href="/notifications" className="text-cx-link hover:underline">Notifications</Link>} />

      <Section title="Delivery" desc="Off until a provider is chosen. People still get every notice in the bell either way.">
        <ActionForm action={saveDelivery} className="space-y-4">
          <div className="max-w-xs">
            <label htmlFor="provider" className={labelCls}>Provider</label>
            <select required id="provider" name="provider" defaultValue={c.provider} className={inputCls}>
              <option value="off">Off</option>
              {providerList().map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="email_on" defaultChecked={c.email_on} /> Send email</label>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="whatsapp_on" defaultChecked={c.whatsapp_on} /> Send WhatsApp</label>
          <Submit className={btnPrimary}>Save</Submit>
        </ActionForm>
        <p className="mt-4 text-[12.5px] text-cx-muted">No real email or WhatsApp provider is connected yet. &quot;Log only&quot; handles each message without sending anything, so you can see who would be told what.</p>
      </Section>

      {on && (
        <Section title="Messages" desc={Object.entries(s.counts).map(([k, v]) => `${v} ${k}`).join(", ") || "None yet"}
          right={<ActionForm action={sendQueued}><Submit className={btnGhost} pending="Sending">Send queued now</Submit></ActionForm>} flush>
          {s.recent.length ? (
            <Table head={[{ label: "To" }, { label: "Channel" }, { label: "Message" }, { label: "State" }]}>
              {s.recent.map((m) => (
                <tr key={m.id}>
                  <td className={td}>{m.to}<span className="block text-[12px] text-cx-faint">{m.address}</span></td>
                  <td className={td}>{m.channel === "email" ? "Email" : "WhatsApp"}</td>
                  <td className={td}>{m.subject}</td>
                  <td className={td}><Status tone={TONE[m.status as keyof typeof TONE] ?? "off"}>{m.status}</Status>{m.error && <span className="block text-[12px] text-cx-bad">{m.error}</span>}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No messages yet.</Empty>}
        </Section>
      )}
    </div>
  );
}
