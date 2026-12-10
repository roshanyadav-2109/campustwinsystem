import { headers } from "next/headers";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { SCOPES, EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { SIGNATURE_HELP } from "@/lib/webhooks";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { OnceSecret } from "@/components/once-secret";
import { createApiKey, revokeApiKey, addWebhook, webhookAction } from "./actions";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";

type Key = { id: number; name: string; key_hint: string; scopes: string[]; expires_at: string | null; revoked_at: string | null; rate_limit: number };
type Use = { key_id: number; last_used_at: string | null; total: number };
type Hook = { id: number; url: string; description: string | null; events: string[]; secret_hint: string; active: boolean; disabled_reason: string | null };
type Del = { id: number; event: string; status: string; attempts: number; http_status: number | null; last_error: string | null; created_at: string };
type Ref = { id: number; job_id: number | null; note: string | null; status: string; alumnus_ref: { name?: string; batch_year?: number; company?: string }; created_at: string };

export default async function Developer() {
  const c = await requireConfig();
  const l = loose(c.db);
  const [{ data: keys }, { data: uses }, { data: hooks }, { data: dels }, { data: refs }] = await Promise.all([
    l.from("api_key").select("id, name, key_hint, scopes, expires_at, revoked_at, rate_limit").eq("org_id", c.org.id).order("id", { ascending: false }).limit(50),
    l.from("api_key_use").select("key_id, last_used_at, total").eq("org_id", c.org.id),
    l.from("webhook_endpoint").select("id, url, description, events, secret_hint, active, disabled_reason").eq("org_id", c.org.id).order("id"),
    // without the payload (student and drive data), for the IT coordinator too (plc.webhook_deliveries, 0978)
    l.rpc("webhook_deliveries", { p_org: c.org.id, p_limit: 25 }),
    l.from("referral").select("id, job_id, note, status, alumnus_ref, created_at").eq("org_id", c.org.id).order("id", { ascending: false }).limit(25),
  ]);
  const use = new Map(((uses ?? []) as Use[]).map((u) => [u.key_id, u]));
  const host = (await headers()).get("host") ?? "placement.campustwin.org";
  const base = `https://${host}/api/v1`;
  return (
    <div className="space-y-4">
      <PageHeader title="Developer" sub="Connect your own systems: read-only API keys and signed webhooks. Contact details, dates of birth, gender and marks are never available here." />
      <OnceSecret />
      <Section title="API keys" desc={`Send the key as: Authorization: Bearer <key>. Base address ${base}. Description: ${base}/openapi.json`} flush>
        {((keys ?? []) as Key[]).length ? (
          <Table head={[{ label: "Name" }, { label: "Key" }, { label: "Access" }, { label: "Last used" }, { label: "" }]}>
            {((keys ?? []) as Key[]).map((k) => (
              <tr key={k.id}><td className={td}>{k.name}</td><td className={`${td} font-mono text-[12.5px]`}>{k.key_hint}</td><td className={td}>{k.scopes.join(", ")}</td>
                <td className={td}>{use.get(k.id)?.last_used_at ? `${fmtWhen(use.get(k.id)!.last_used_at!)} (${use.get(k.id)!.total} calls)` : "never"}</td>
                <td className={td}>{k.revoked_at ? <Status tone="off">revoked</Status> : <ActionForm action={revokeApiKey}><input type="hidden" name="id" value={k.id} /><Submit className={btnQuiet}>Revoke</Submit></ActionForm>}</td></tr>
            ))}
          </Table>
        ) : <Empty>No keys yet.</Empty>}
        <div className="border-t border-cx-line p-5">
          <ActionForm action={createApiKey} reset className="grid gap-3 md:grid-cols-3">
            <div><label htmlFor="kn" className={labelCls}>Name</label><input id="kn" name="name" required maxLength={80} placeholder="College ERP" className={inputCls} /></div>
            <div><label htmlFor="ke" className={labelCls}>Expires (optional)</label><input id="ke" name="expires" type="date" className={inputCls} /></div>
            <div><label htmlFor="kr" className={labelCls}>Calls a minute</label><input id="kr" name="rate" type="number" min={10} max={3000} defaultValue={300} className={inputCls} /></div>
            <fieldset className="md:col-span-3"><legend className={labelCls}>Access</legend>
              {SCOPES.map((s) => <label key={s.code} className="mb-1 flex items-start gap-2 text-[13.5px]"><input type="checkbox" name="scope" value={s.code} className="mt-1" /><span>{s.label}<span className="block text-[12.5px] text-cx-muted">{s.note}</span></span></label>)}</fieldset>
            <div className="md:col-span-3"><label htmlFor="ki" className={labelCls}>Allowed addresses (optional, separated by spaces)</label><input id="ki" name="ip" placeholder="203.0.113.5 198.51.100.0/24" className={inputCls} /></div>
            <div><Submit className={btnPrimary}>Create key</Submit></div>
          </ActionForm>
        </div>
      </Section>
      <Section title="Webhooks" desc="We call your https address when something happens." flush>
        <ul className="list-disc px-10 py-3 text-[12.5px] text-cx-muted">{SIGNATURE_HELP.map((x) => <li key={x}>{x}</li>)}</ul>
        {((hooks ?? []) as Hook[]).length ? (
          <ul className="divide-y divide-cx-line border-t border-cx-line">
            {((hooks ?? []) as Hook[]).map((h) => (
              <li key={h.id} className="px-5 py-3">
                <p className="text-[14px] font-medium text-cx-text">{h.url} {h.active ? <Status tone="ok">on</Status> : <Status tone="bad">off</Status>}</p>
                <p className="text-[12.5px] text-cx-muted">{h.events.join(", ")} · secret ends {h.secret_hint}{h.disabled_reason ? ` · ${h.disabled_reason}` : ""}</p>
                <div className="mt-1 flex flex-wrap gap-3">
                  {(["test", h.active ? "off" : "on", "rotate", "remove"] as const).map((d) => (
                    <ActionForm key={d} action={webhookAction}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="do" value={d} /><Submit className={btnQuiet}>{({ test: "Send a test", on: "Switch on", off: "Switch off", rotate: "New secret", remove: "Remove" })[d]}</Submit></ActionForm>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>No addresses yet.</Empty>}
        <div className="border-t border-cx-line p-5">
          <ActionForm action={addWebhook} reset className="grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2"><label htmlFor="wu" className={labelCls}>Address (https)</label><input id="wu" name="url" type="url" required className={inputCls} /></div>
            <div className="md:col-span-2"><label htmlFor="wd" className={labelCls}>Note</label><input id="wd" name="description" maxLength={120} className={inputCls} /></div>
            <fieldset className="md:col-span-2"><legend className={labelCls}>Events</legend>
              {EVENTS.map((e) => <label key={e.code} className="mb-1 flex items-start gap-2 text-[13.5px]"><input type="checkbox" name="event" value={e.code} defaultChecked className="mt-1" /><span><b>{e.code}</b><span className="block text-[12.5px] text-cx-muted">{e.note}</span></span></label>)}</fieldset>
            <div><Submit className={btnPrimary}>Add address</Submit></div>
          </ActionForm>
        </div>
      </Section>
      <Section title="Recent deliveries" right={<ActionForm action={webhookAction}><input type="hidden" name="do" value="sweep" /><Submit className={btnGhost}>Run now</Submit></ActionForm>} flush>
        {((dels ?? []) as Del[]).length ? (
          <Table head={[{ label: "Event" }, { label: "Status" }, { label: "Tries", right: true }, { label: "Answer" }, { label: "When" }, { label: "" }]}>
            {((dels ?? []) as Del[]).map((d) => (
              <tr key={d.id}><td className={td}>{d.event}</td><td className={td}><Status tone={d.status === "delivered" ? "ok" : d.status === "dead" ? "bad" : "warn"}>{d.status}</Status></td><td className={`${td} text-right`}>{d.attempts}</td>
                <td className={td}>{d.http_status ?? d.last_error ?? ""}</td><td className={td}>{fmtWhen(d.created_at)}</td>
                <td className={td}>{d.status === "dead" && <ActionForm action={webhookAction}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="do" value="redeliver" /><Submit className={btnQuiet}>Send again</Submit></ActionForm>}</td></tr>
            ))}
          </Table>
        ) : <Empty>Nothing sent yet.</Empty>}
      </Section>
      <Section title="What the API offers" flush>
        <Table head={[{ label: "Request" }, { label: "Access" }, { label: "What it does" }]}>
          {ENDPOINTS.map((e) => <tr key={e.path}><td className={`${td} font-mono text-[12.5px]`}>{e.method} {e.path}</td><td className={td}>{e.scope}</td><td className={td}>{e.summary}</td></tr>)}
        </Table>
      </Section>
      <Section title="Alumni referrals received" desc="Filled by the Eternity Alumni link when it is switched on (plc.import_alumni_referrals). Nothing arrives until then." flush>
        {((refs ?? []) as Ref[]).length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Job" }, { label: "Note" }, { label: "When" }]}>
            {((refs ?? []) as Ref[]).map((r) => <tr key={r.id}><td className={td}>{[r.alumnus_ref?.name, r.alumnus_ref?.batch_year, r.alumnus_ref?.company].filter(Boolean).join(" · ")}</td>
              <td className={td}>{r.job_id ?? ""}</td><td className={td}>{r.note ?? ""}</td><td className={td}>{fmtWhen(r.created_at)}</td></tr>)}
          </Table>
        ) : <Empty>None yet.</Empty>}
      </Section>
    </div>
  );
}
