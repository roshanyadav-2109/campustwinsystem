import { PhoneConnectors, PhoneLines } from "@/phone/settings/connectors";
import { onPhone } from "@/phone/on-phone";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { CHANNEL_TITLE, PROVIDERS, PROVIDER_BY_ID, type Connector, type Provider } from "@/lib/connectors";
import { Section, Table, td, tdHide, Status, Chip, Empty, Facts, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Staff } from "@/components/people";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { saveConnector, activateConnector, removeConnector, testConnector, setLine } from "./actions";
import { counsellorsOf } from "@/lib/data";
import { Logo, logoOf, SourceMark } from "@/components/dash/marks";

export const metadata = { title: "Connect your accounts" };
export const dynamic = "force-dynamic";

const CHANNELS = ["email", "sms", "whatsapp", "calls"] as const;
const part = "mt-5 border-t border-cx-line pt-4";
const partHead = "mb-3 text-[14px] font-semibold";

function Fields({ p, c }: { p: Provider; c?: Connector }) {
  const k = `-${c ? c.id : `new-${p.id}`}`;
  const req = <span className="text-cx-bad" aria-hidden="true"> *</span>;
  return (
    <>
      <input type="hidden" name="provider" value={p.id} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <p className="rounded-md bg-[#f1f7ff] px-3 py-2 text-[12.5px] text-cx-text-2">{p.note}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor={`label${k}`} className={labelCls}>Name on this screen</label><input id={`label${k}`} name="label" defaultValue={c?.label ?? p.label.split(" (")[0]} className={inputCls} maxLength={80} /></div>
        {p.fields.map((fl) => (
          <div key={fl.name}>
            <label htmlFor={`f_${fl.name}${k}`} className={labelCls}>{fl.label}{fl.need ? req : null}</label>
            {fl.secret ? (
              <input id={`f_${fl.name}${k}`} name={`f_${fl.name}`} type="password" autoComplete="new-password" className={inputCls}
                placeholder={c?.hints?.[fl.name] ? `Saved (${c.hints[fl.name]}); type to change` : "Paste it here"} />
            ) : (
              <input id={`f_${fl.name}${k}`} name={`f_${fl.name}`} defaultValue={c?.config?.[fl.name] ?? ""} placeholder={fl.placeholder} className={inputCls} />
            )}
          </div>
        ))}
        {p.channel !== "calls" && (
          <>
            <div><label htmlFor={`rate${k}`} className={labelCls}>Messages a minute</label><input id={`rate${k}`} name="rate_per_min" inputMode="numeric" defaultValue={c?.rate_per_min ?? 60} className={inputCls} /></div>
            <div><label htmlFor={`cap${k}`} className={labelCls}>Daily limit (optional)</label><input id={`cap${k}`} name="daily_cap" inputMode="numeric" defaultValue={c?.daily_cap ?? ""} className={inputCls} /></div>
          </>
        )}
      </div>
      <p className="text-[12px] text-cx-muted">Keys are never shown again.</p>
    </>
  );
}

// The company's own logo; a plain drawing where there is none (your own mail server is nobody's brand), else the first letter.
function Mark({ p }: { p: Provider }) {
  const file = p.id === "smtp" ? null : logoOf(p.label);
  return (
    <span className="edge flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white">
      {file ? <Logo file={file} size={28} /> : p.id === "smtp" ? <SourceMark kind="email" size={26} /> : <span aria-hidden="true" className="text-[19px] font-semibold text-cx-blue">{p.label.charAt(0)}</span>}
    </span>
  );
}
const shortName = (p: Provider) => (p.id === "smtp" ? "Your mail server" : p.label.split(" (")[0]);

function Card({ p, name, state, tone, children }: { p: Provider; name: string; state: string; tone: "ok" | "off" | "warn"; children: React.ReactNode }) {
  return (
    <li className="edge flex min-w-0 flex-col items-start gap-3 rounded-xl bg-cx-card p-4">
      <div className="flex w-full items-center gap-3"><Mark p={p} /><p className="min-w-0 flex-1 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]">{name}</p></div>
      <div className="mt-auto flex w-full flex-wrap items-center justify-between gap-2"><Status tone={tone}>{state}</Status>{children}</div>
    </li>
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
  const addForm = (p: Provider) => <ActionForm action={saveConnector} reset className="space-y-4"><Fields p={p} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>;
  const phone = await onPhone();
  const manage = (c: Connector, p: Provider) => {
    const ch = p.channel;
    const statusUrl = `${origin}/api/connectors/${ch === "calls" ? "calls" : "status"}/${c.status_key}`;
    return (
    <>
                      <div className="mb-4 flex items-center gap-3">
                        <Mark p={p} />
                        <p className="min-w-0 flex-1 text-[13.5px] text-cx-text-2">{p.label.split(" (")[0]}</p>
                        <ActionForm action={activateConnector}>
                          <input type="hidden" name="id" value={c.id} /><input type="hidden" name="on" value={c.is_active ? "0" : "1"} />
                          <Submit className={c.is_active ? btnGhost : btnPrimary} pending="Saving">{c.is_active ? "Switch off" : "Switch on"}</Submit>
                        </ActionForm>
                      </div>
                      <Facts rows={[
                        ["Keys", Object.keys(c.hints).length ? `Saved (${Object.values(c.hints).join(", ")})` : "None yet"],
                        ...(ch !== "calls" ? [["Last 7 days", `${c.sent_7d} sent, ${c.failed_7d} failed`] as [string, string]] : []),
                        ...(c.tested_at ? [[`Test, ${when(c.tested_at)}`, `${c.tested_ok ? "Sent" : "Not sent"}${c.test_note ? ` (${c.test_note})` : ""}`] as [string, string]] : []),
                      ]} />
                      <div className={part}>
                        <h3 className={partHead}>Keys and settings</h3>
                        <ActionForm action={saveConnector} className="space-y-4"><Fields p={p} c={c} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                      </div>
                      {ch !== "calls" && (
                        <div className={part}>
                          <h3 className={partHead}>Send a test</h3>
                          <ActionForm action={testConnector} className="space-y-3">
                            <input type="hidden" name="id" value={c.id} />
                            <div><label htmlFor={`to-${c.id}`} className={labelCls}>{ch === "email" ? "Email address" : "Mobile number"}<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id={`to-${c.id}`} name="to" className={inputCls} placeholder={ch === "email" ? "you@yourcollege.edu.in" : "98xxxxxxxx"} /></div>
                            <div><label htmlFor={`ref-${c.id}`} className={labelCls}>{ch === "sms" ? "DLT template id (the registered id of this wording)" : ch === "whatsapp" ? "Approved template name (optional)" : "Template (not used)"}</label><input id={`ref-${c.id}`} name="template_ref" className={inputCls} disabled={ch === "email"} /></div>
                            <Submit className={btnGhost} pending="Sending">Send test</Submit>
                          </ActionForm>
                        </div>
                      )}
                      <details className={part}>
                        <summary className="cursor-pointer text-[14px] font-semibold">{ch === "calls" ? "Call events address" : "Delivery reports address"}</summary>
                        <p className="mt-2 text-[12.5px] text-cx-muted">{ch === "calls"
                          ? "Give this to the provider for call events. Calls then show on each enquiry."
                          : ch === "whatsapp" && c.provider === "meta_wa"
                            ? "In the Meta app's WhatsApp settings (Webhooks), use this address, and the key at its end as the verify token."
                            : "Give this to the provider for delivery reports and STOP replies."}</p>
                        <input readOnly aria-label="Address" value={statusUrl} className={`${inputCls} mt-2 font-mono text-[12px]`} />
                      </details>
                      <details className={part}>
                        <summary className="cursor-pointer text-[14px] font-semibold">Add another {shortName(p)} account</summary>
                        <div className="mt-3">{addForm(p)}</div>
                      </details>
                      <ActionForm action={removeConnector} className={part}>
                        <input type="hidden" name="id" value={c.id} />
                        <ConfirmSubmit className={btnQuiet} message="Remove this connector and delete its keys?">Remove</ConfirmSubmit>
                      </ActionForm>
    </>
    );
  };
  const setLineSheet = (
                <Panel button="Set a line" title="Calling line">
                  <ActionForm action={setLine} className="space-y-4">
                    <div><label htmlFor="line-user" className={labelCls}>Counsellor</label>
                      <select id="line-user" name="user" className={inputCls}>{team.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
                    <div><label htmlFor="line-phone" className={labelCls}>Phone (blank removes)</label><input id="line-phone" name="phone" inputMode="tel" className={inputCls} /></div>
                    <div><label htmlFor="line-ref" className={labelCls}>Agent id</label><input id="line-ref" name="agent_ref" className={inputCls} /></div>
                    <Submit className={btnPrimary} pending="Saving">Save line</Submit>
                  </ActionForm>
                </Panel>
  );
  return (
    <div className="space-y-6">
      {demo && <p role="status"><Chip tone="warn">Demo: nothing is sent and no call is placed</Chip></p>}
      {CHANNELS.map((ch) => {
        const mine = list.filter((c) => c.channel === ch);
        const rest = PROVIDERS.filter((p) => p.channel === ch && !mine.some((c) => c.provider === p.id));
        if (phone) return (
          <div key={ch} className="space-y-3">
            <PhoneConnectors title={CHANNEL_TITLE[ch]} apps={[
              ...mine.flatMap((c) => { const p = PROVIDER_BY_ID[c.provider]; return p ? [{ key: String(c.id), name: c.label, title: c.label, mark: <Mark p={p} />, state: c.is_active ? "On" : "Off", tone: c.is_active ? "ok" as const : "off" as const, sheet: manage(c, p) }] : []; }),
              ...rest.map((p) => ({ key: p.id, name: shortName(p), title: `Connect ${shortName(p)}`, mark: <Mark p={p} />, state: "Not connected", tone: "off" as const, sheet: addForm(p) })),
            ]} />
            {ch === "calls" && <PhoneLines lines={lines} add={setLineSheet} />}
          </div>
        );
        return (
          <section key={ch} aria-label={CHANNEL_TITLE[ch]}>
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{CHANNEL_TITLE[ch]}</h2>
              {ch !== "calls" && <p className="text-[12.5px] text-cx-muted">One can be on at a time</p>}
            </div>
            <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">
              {mine.map((c) => {
                const p = PROVIDER_BY_ID[c.provider];
                if (!p) return null;
                return (
                  <Card key={c.id} p={p} name={c.label} tone={c.is_active ? "ok" : "off"} state={c.is_active ? "On" : "Connected, off"}>
                    <Panel button="Manage" title={c.label} label={`Manage ${c.label}`} wide>{manage(c, p)}                    </Panel>
                  </Card>
                );
              })}
              {rest.map((p) => (
                <Card key={p.id} p={p} name={shortName(p)} tone="off" state="Not connected">
                  <Panel button="Connect" title={`Connect ${shortName(p)}`} label={`Connect ${shortName(p)}`} wide>{addForm(p)}</Panel>
                </Card>
              ))}
            </ul>
            {ch === "calls" && (
              <Section title="Calling lines" className="mt-3" flush right={setLineSheet}>
                {lines.length ? (
                  <Table head={[{ label: "Counsellor" }, { label: "Phone" }, { label: "Agent id", hide: true }]}>
                    {lines.map((l) => <tr key={l.user_id}><td className={td}><Staff name={l.name} /></td><td className={`${td} tabular-nums`}>{l.phone}</td><td className={tdHide}>{l.agent_ref}</td></tr>)}
                  </Table>
                ) : <Empty>No lines yet. Counsellors can set their own in My devices.</Empty>}
              </Section>
            )}
          </section>
        );
      })}
    </div>
  );
}
