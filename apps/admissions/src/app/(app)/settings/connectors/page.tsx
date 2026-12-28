import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { CHANNEL_TITLE, PROVIDERS, PROVIDER_BY_ID, type Connector, type Provider } from "@/lib/connectors";
import { Section, Status, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { saveConnector, activateConnector, removeConnector, testConnector, setLine } from "./actions";
import { counsellorsOf } from "@/lib/data";
import { Logo, logoOf } from "@/components/dash/marks";

export const metadata = { title: "Connect your accounts" };
export const dynamic = "force-dynamic";

const CHANNELS = ["email", "sms", "whatsapp", "calls"] as const;

function Fields({ p, c }: { p: Provider; c?: Connector }) {
  return (
    <>
      <input type="hidden" name="provider" value={p.id} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <p className="text-[12.5px] text-cx-muted">{p.note}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={labelCls}>Name on this screen</label><input name="label" defaultValue={c?.label ?? p.label.split(" (")[0]} className={inputCls} maxLength={80} /></div>
        {p.fields.map((fl) => (
          <div key={fl.name}>
            <label className={labelCls}>{fl.label}{fl.need ? " *" : ""}</label>
            {fl.secret ? (
              <input name={`f_${fl.name}`} type="password" autoComplete="new-password" className={inputCls}
                placeholder={c?.hints?.[fl.name] ? `Saved (${c.hints[fl.name]}); type to change` : "Paste it here"} />
            ) : (
              <input name={`f_${fl.name}`} defaultValue={c?.config?.[fl.name] ?? ""} placeholder={fl.placeholder} className={inputCls} />
            )}
          </div>
        ))}
        {p.channel !== "calls" && (
          <>
            <div><label className={labelCls}>Messages a minute</label><input name="rate_per_min" inputMode="numeric" defaultValue={c?.rate_per_min ?? 60} className={inputCls} /></div>
            <div><label className={labelCls}>Daily limit (optional)</label><input name="daily_cap" inputMode="numeric" defaultValue={c?.daily_cap ?? ""} className={inputCls} /></div>
          </>
        )}
      </div>
      <p className="text-[12px] text-cx-muted">Keys are stored encrypted and are never shown again. Fields marked * are needed to switch it on.</p>
    </>
  );
}

// Settings, Connectors (1049, 1050): the institution's own email, SMS, WhatsApp and calling providers. Admissions head (the IT coordinator
// can do the same through the database). One provider per channel is on at a time.
export default async function Connectors() {
  const ctx = await requireHead();
  const [{ data }, h, { data: ln }, team] = await Promise.all([loose(ctx.db).rpc("connectors", { p_org: ctx.org.id }), headers(),
    loose(ctx.db).rpc("agent_lines", { p_org: ctx.org.id }), counsellorsOf(ctx)]);
  const lines = (ln ?? []) as { user_id: string; name: string; phone: string; agent_ref: string | null }[];
  const list = (data ?? []) as Connector[];
  const origin = `https://${h.get("host") ?? ""}`;
  const demo = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";
  return (
    <div className="max-w-[980px] space-y-4">
      <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
        {demo ? "Demo: you can try these screens, but the demo never sends a message or places a call." : "Connect your institution's own accounts. Messages are sent from your accounts, at your provider's prices."}
      </p>
      {CHANNELS.map((ch) => {
        const mine = list.filter((c) => c.channel === ch);
        return (
          <Section key={ch} title={CHANNEL_TITLE[ch]} desc={ch === "calls" ? "Show calls on each enquiry's timeline, and call from the enquiry page." : "One provider is on at a time; switching another on turns this one off."} flush>
            {mine.length ? (
              <ul className="divide-y divide-cx-line">
                {mine.map((c) => {
                  const p = PROVIDER_BY_ID[c.provider];
                  const statusUrl = `${origin}/api/connectors/${ch === "calls" ? "calls" : "status"}/${c.status_key}`;
                  return (
                    <li key={c.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">{logoOf(p?.label ?? c.provider) && <Logo file={logoOf(p?.label ?? c.provider)!} size={30} />}<div className="min-w-0">
                          <p className="text-[14px] font-medium text-cx-text">{c.label}</p>
                          <p className="mt-0.5 text-[12.5px] text-cx-muted">{p?.label ?? c.provider}{Object.keys(c.hints).length ? ` · keys saved (${Object.values(c.hints).join(", ")})` : " · no keys yet"}</p>
                          {ch !== "calls" && <p className="mt-0.5 text-[12.5px] text-cx-muted">Last 7 days: {c.sent_7d} sent, {c.failed_7d} failed</p>}
                          {c.tested_at && <p className="mt-0.5 text-[12.5px] text-cx-muted">Test {when(c.tested_at)}: {c.tested_ok ? "sent" : "not sent"}{c.test_note ? ` (${c.test_note})` : ""}</p>}
                        </div></div>
                        <div className="flex items-center gap-3">
                          <Status tone={c.is_active ? "ok" : "off"}>{c.is_active ? "On" : "Off"}</Status>
                          <ActionForm action={activateConnector}>
                            <input type="hidden" name="id" value={c.id} /><input type="hidden" name="on" value={c.is_active ? "0" : "1"} />
                            <Submit className={c.is_active ? btnGhost : btnPrimary} pending="Saving">{c.is_active ? "Switch off" : "Switch on"}</Submit>
                          </ActionForm>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {p && (
                          <details className="w-full">
                            <summary className={`${btnGhost} cursor-pointer list-none`}>Edit keys and settings</summary>
                            <div className="mt-3 rounded-md border border-cx-line p-4">
                              <ActionForm action={saveConnector} className="space-y-3"><Fields p={p} c={c} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                            </div>
                          </details>
                        )}
                        {ch !== "calls" && (
                          <details className="w-full">
                            <summary className={`${btnGhost} cursor-pointer list-none`}>Send a test</summary>
                            <ActionForm action={testConnector} className="mt-3 grid gap-3 rounded-md border border-cx-line p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                              <input type="hidden" name="id" value={c.id} />
                              <div><label className={labelCls}>{ch === "email" ? "Email address *" : "Mobile number *"}</label><input name="to" className={inputCls} placeholder={ch === "email" ? "you@yourcollege.edu.in" : "98xxxxxxxx"} /></div>
                              <div><label className={labelCls}>{ch === "sms" ? "DLT template id (India: the registered id of this SMS wording)" : ch === "whatsapp" ? "Approved template name (optional)" : "Template (not used)"}</label><input name="template_ref" className={inputCls} disabled={ch === "email"} /></div>
                              <Submit className={btnGhost} pending="Sending">Send test</Submit>
                            </ActionForm>
                          </details>
                        )}
                        <details className="w-full">
                          <summary className={`${btnGhost} cursor-pointer list-none`}>{ch === "calls" ? "Call events address" : "Delivery reports address"}</summary>
                          <div className="mt-3 rounded-md border border-cx-line p-4">
                            <p className="text-[12.5px] text-cx-muted">{ch === "calls"
                              ? "Give this address to the provider for call events (answered, missed, recording). Calls appear on the enquiry's timeline."
                              : ch === "whatsapp" && c.provider === "meta_wa"
                                ? "In the Meta app's WhatsApp settings (Webhooks), use this address and the key at its end as the verify token. Delivery, read and STOP replies come back here."
                                : "Give this address to the provider for delivery reports. Delivered, read, failed and STOP replies come back here."}</p>
                            <input readOnly aria-label="Address" value={statusUrl} className={`${inputCls} mt-2 font-mono text-[12px]`} />
                          </div>
                        </details>
                        <ActionForm action={removeConnector}>
                          <input type="hidden" name="id" value={c.id} />
                          <ConfirmSubmit className={btnQuiet} message="Remove this connector and delete its keys?">Remove</ConfirmSubmit>
                        </ActionForm>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : <Empty>{ch === "calls" ? "No calling provider. Counsellors can still call from their phones and log the call." : "No provider yet. Messages wait in Messages, Sent and waiting."}</Empty>}
            {ch === "calls" && (
              <div className="border-t border-cx-line px-5 py-3">
                <p className="text-[13.5px] font-medium text-cx-text">Calling lines</p>
                <p className="mt-0.5 text-[12.5px] text-cx-muted">Each counsellor sets their own in My devices; you can set them here.</p>
                {lines.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[13px] text-cx-text-2">{lines.map((l) => <li key={l.user_id}>{l.name}: {l.phone}{l.agent_ref ? ` (agent ${l.agent_ref})` : ""}</li>)}</ul>
                )}
                <ActionForm action={setLine} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                  <div><label className={labelCls}>Counsellor</label>
                    <select name="user" className={inputCls}>{team.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
                  <div><label className={labelCls}>Phone (blank removes)</label><input name="phone" inputMode="tel" className={inputCls} /></div>
                  <div><label className={labelCls}>Agent id</label><input name="agent_ref" className={inputCls} /></div>
                  <Submit className={btnGhost} pending="Saving">Save line</Submit>
                </ActionForm>
              </div>
            )}
            <div className="border-t border-cx-line px-5 py-3">
              <details>
                <summary className="cursor-pointer text-[13.5px] font-medium text-cx-link">Add a provider</summary>
                <div className="mt-3 space-y-3">
                  {PROVIDERS.filter((p) => p.channel === ch).map((p) => (
                    <details key={p.id} className="rounded-md border border-cx-line">
                      <summary className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-[13.5px] text-cx-text">{logoOf(p.label) ? <Logo file={logoOf(p.label)!} size={22} /> : <span aria-hidden="true" className="w-[22px]" />}{p.label}</summary>
                      <div className="border-t border-cx-line p-4">
                        <ActionForm action={saveConnector} reset className="space-y-3"><Fields p={p} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
                      </div>
                    </details>
                  ))}
                </div>
              </details>
            </div>
          </Section>
        );
      })}
    </div>
  );
}
