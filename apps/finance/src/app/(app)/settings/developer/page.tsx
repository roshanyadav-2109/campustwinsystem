import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { SCOPES, EVENTS } from "@/lib/api-spec";
import { Section, Table, td, Empty, Status, btnGhost, btnPrimary, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RevealForm } from "./dev-forms";
import { createKey, revokeKey, addWebhook, rotateSecret, switchWebhook, removeWebhook, testWebhook, redeliver, sweepNow } from "./actions";

export const metadata = { title: "Developer" };

type Key = { id: number; name: string; key_hint: string; scopes: string[]; ip_allow: string[] | null; expires_at: string | null; revoked_at: string | null; rate_limit: number; created_at: string };
type Use = { key_id: number; last_used_at: string | null; last_ip: string | null; total: number };
type Hook = { id: number; url: string; description: string | null; events: string[]; secret_hint: string; active: boolean; fail_streak: number; disabled_reason: string | null };
type Del = { id: number; endpoint_id: number; event: string; status: string; attempts: number; http_status: number | null; last_error: string | null; created_at: string; delivered_at: string | null; next_attempt_at: string };

const when = (ts: string | null) => (ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never");

// Keys and webhooks for the organisation's own software and IT team. Owner and Finance Head only.
export default async function Developer() {
  const ctx = await requireOwnerOrHead();
  const db = loose(ctx.db);
  const [{ data: keys }, { data: uses }, { data: hooks }, { data: dels }] = await Promise.all([
    db.from("api_key").select("id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(50),
    db.from("api_key_use").select("key_id, last_used_at, last_ip, total").eq("org_id", ctx.org.id),
    db.from("webhook_endpoint").select("id, url, description, events, secret_hint, active, fail_streak, disabled_reason").eq("org_id", ctx.org.id).order("id"),
    db.from("webhook_delivery").select("id, endpoint_id, event, status, attempts, http_status, last_error, created_at, delivered_at, next_attempt_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(40),
  ]);
  const use = new Map(((uses ?? []) as Use[]).map((u) => [u.key_id, u]));
  const hookUrl = new Map(((hooks ?? []) as Hook[]).map((h) => [h.id, h.url]));

  return (
    <div>
      <p className="mb-4 text-[13px] text-cx-text-2">
        Let your IT team, your ERP or TallyPrime read your books safely, and send in drafts. Nothing can be posted through a key: posting stays in the app, with approvals. Every call is written to the audit trail as &quot;API key: name&quot;.{" "}
        <a className={linkCls} href="/settings/developer/docs">Read the API guide and the TallyPrime helper</a> · <a className={linkCls} href="/api/v1/openapi.json">OpenAPI file</a>
      </p>

      <Section title="API keys" desc="A key works like a password for one purpose. It is shown once when made and stored only as a fingerprint here. Revoke it any time.">
        {(keys ?? []).length === 0 ? <Empty>No keys yet.</Empty> : (
          <Table head={[{ label: "Name" }, { label: "Access" }, { label: "Limits" }, { label: "Last used" }, { label: "" }]}>
            {((keys ?? []) as Key[]).map((k) => {
              const u = use.get(k.id);
              const dead = !!k.revoked_at || (k.expires_at && new Date(k.expires_at) < new Date());
              return (
                <tr key={k.id}>
                  <td className={td}>{k.name}<div className="font-mono text-[12px] text-cx-muted">{k.key_hint}</div></td>
                  <td className={td}><span className="text-[12.5px]">{k.scopes.join(", ")}</span></td>
                  <td className={td}>
                    <div className="text-[12.5px]">{k.ip_allow?.length ? `From ${k.ip_allow.join(", ")}` : "Any address"}</div>
                    <div className="text-[12.5px] text-cx-muted">{k.expires_at ? `Expires ${when(k.expires_at)}` : "No expiry"} · {k.rate_limit} a minute</div>
                  </td>
                  <td className={td}>{when(u?.last_used_at ?? null)}<div className="text-[12px] text-cx-muted">{u?.total ?? 0} calls{u?.last_ip ? ` · ${u.last_ip}` : ""}</div></td>
                  <td className={td + " text-right"}>
                    {k.revoked_at ? <Status tone="off">Revoked</Status> : dead ? <Status tone="bad">Expired</Status> : (
                      <ActionForm action={revokeKey}><input type="hidden" name="id" value={k.id} /><Submit className={btnQuiet} pending="Revoking">Revoke</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
        <RevealForm action={createKey} button="Create key" buttonClass={btnPrimary} pending="Creating" className="mt-4 space-y-3 border-t border-cx-line pt-4">
          <p className="text-[13px] font-medium text-cx-text">New key</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><label htmlFor="k-name" className={labelCls}>Name</label><input id="k-name" name="name" required maxLength={80} placeholder="ERP sync" className={inputCls} /></div>
            <div>
              <label htmlFor="k-days" className={labelCls}>Expires</label>
              <select id="k-days" name="days" className={inputCls} defaultValue="365"><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option><option value="730">In 2 years</option><option value="0">Never</option></select>
            </div>
            <div><label htmlFor="k-rate" className={labelCls}>Calls a minute</label><input id="k-rate" name="rate" type="number" min={10} max={3000} defaultValue={300} className={inputCls} /></div>
            <div><label htmlFor="k-ips" className={labelCls}>Allowed addresses (optional)</label><input id="k-ips" name="ips" placeholder="203.0.113.5, 198.51.100.0/24" className={inputCls} /></div>
          </div>
          <fieldset>
            <legend className={labelCls}>Access</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {SCOPES.map((s) => {
                return (
                  <label key={s.code} className="flex items-start gap-2 text-[13px] text-cx-text-2">
                    <input type="checkbox" name="scope" value={s.code} className="mt-0.5" />
                    <span>{s.label} <span className="font-mono text-[11.5px] text-cx-muted">{s.code}</span>{s.note && <span className="block text-[12px] text-cx-muted">{s.note}</span>}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </RevealForm>
      </Section>

      <Section title="Webhooks" desc="Eternity Finance sends a signed message to your address when something happens. Failed messages are retried for about a day; an address that keeps failing is switched off.">
        {(hooks ?? []).length === 0 ? <Empty>No addresses yet.</Empty> : (
          <Table head={[{ label: "Address" }, { label: "Events" }, { label: "State" }, { label: "" }]}>
            {((hooks ?? []) as Hook[]).map((h) => (
              <tr key={h.id}>
                <td className={td}><span className="break-all">{h.url}</span>{h.description && <div className="text-[12px] text-cx-muted">{h.description}</div>}<div className="text-[12px] text-cx-muted">Secret ends {h.secret_hint}</div></td>
                <td className={td}><span className="text-[12.5px]">{h.events.join(", ")}</span></td>
                <td className={td}>
                  {h.active ? <Status tone={h.fail_streak > 0 ? "warn" : "ok"}>{h.fail_streak > 0 ? `On, ${h.fail_streak} failed` : "On"}</Status> : <Status tone="bad">Off</Status>}
                  {h.disabled_reason && <div className="text-[12px] text-cx-muted">{h.disabled_reason}</div>}
                </td>
                <td className={td}>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <ActionForm action={testWebhook}><input type="hidden" name="id" value={h.id} /><Submit className={btnGhost} pending="Sending">Send test event</Submit></ActionForm>
                    <ActionForm action={switchWebhook}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="on" value={h.active ? "0" : "1"} /><Submit className={btnQuiet} pending="Saving">{h.active ? "Switch off" : "Switch on"}</Submit></ActionForm>
                    <RevealForm action={rotateSecret} button="New secret" buttonClass={btnQuiet} pending="Renewing"><input type="hidden" name="id" value={h.id} /></RevealForm>
                    <ActionForm action={removeWebhook}><input type="hidden" name="id" value={h.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
        <RevealForm action={addWebhook} button="Add address" buttonClass={btnPrimary} pending="Adding" className="mt-4 space-y-3 border-t border-cx-line pt-4">
          <p className="text-[13px] font-medium text-cx-text">New address</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="w-url" className={labelCls}>HTTPS address</label><input id="w-url" name="url" type="url" required maxLength={500} placeholder="https://erp.yourcompany.in/hooks/finance" className={inputCls} /></div>
            <div><label htmlFor="w-desc" className={labelCls}>Note (optional)</label><input id="w-desc" name="desc" maxLength={120} placeholder="Accounting system" className={inputCls} /></div>
          </div>
          <fieldset>
            <legend className={labelCls}>Events</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {EVENTS.map((e) => (
                <label key={e.code} className="flex items-start gap-2 text-[13px] text-cx-text-2">
                  <input type="checkbox" name="event" value={e.code} className="mt-0.5" />
                  <span><span className="font-mono text-[12px]">{e.code}</span><span className="block text-[12px] text-cx-muted">{e.note}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </RevealForm>
      </Section>

      <Section title="Recent deliveries" right={<ActionForm action={sweepNow}><Submit className={btnGhost} pending="Running">Run delivery sweep now</Submit></ActionForm>} desc="Newest first. Deliveries also run by themselves every minute.">
        {(dels ?? []).length === 0 ? <Empty>Nothing sent yet.</Empty> : (
          <Table head={[{ label: "When" }, { label: "Event" }, { label: "Address" }, { label: "Result" }, { label: "" }]}>
            {((dels ?? []) as Del[]).map((d) => (
              <tr key={d.id}>
                <td className={td}>{when(d.created_at)}</td>
                <td className={td}><span className="font-mono text-[12px]">{d.event}</span></td>
                <td className={td}><span className="break-all text-[12.5px]">{hookUrl.get(d.endpoint_id) ?? "Removed"}</span></td>
                <td className={td}>
                  <Status tone={d.status === "delivered" ? "ok" : d.status === "dead" ? "bad" : "warn"}>{d.status === "delivered" ? "Delivered" : d.status === "dead" ? "Failed" : d.status === "sending" ? "Sending" : `Retry ${when(d.next_attempt_at)}`}</Status>
                  <div className="text-[12px] text-cx-muted">{d.attempts} {d.attempts === 1 ? "try" : "tries"}{d.http_status ? ` · HTTP ${d.http_status}` : ""}{d.last_error && d.status !== "delivered" ? ` · ${d.last_error}` : ""}</div>
                </td>
                <td className={td + " text-right"}>{d.status === "dead" && <ActionForm action={redeliver}><input type="hidden" name="id" value={d.id} /><Submit className={btnQuiet} pending="Sending">Send again</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
