"use client";
// API and webhooks, for the institution's software team: keys that let another system read CampusTwin, addresses that are told when
// something happens, and what was sent. A key or a signing secret is shown once, right after it is made, and never again.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, ConfirmDialog, Icon } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day, Notice, State, useAct } from "@/components/student/records";
import { CopyLine, LiveSwitch, PanelForm, Problem, SettingsHead, Views } from "@/components/settings/kit";
import { addWebhook, createKey, redeliver, removeWebhook, revokeKey, rotateWebhook, setWebhook, testWebhook } from "./actions";

export type KeyRow = { id: number; name: string; key_hint: string; scopes: string[]; ip_allow: string[] | null; expires_at: string | null; revoked_at: string | null;
  rate_limit: number; created_at: string; last_used_at: string | null; total: number };
export type HookRow = { id: number; url: string; description: string | null; events: string[]; secret_hint: string; active: boolean; fail_streak: number; disabled_reason: string | null; created_at: string };
export type DeliveryRow = { id: number; endpoint_id: number; event: string; status: string; attempts: number; http_status: number | null; last_error: string | null; created_at: string; delivered_at: string | null };

const SCOPES: { id: string; label: string }[] = [
  { id: "students:read", label: "Students (admission no, name, class, roll no)" },
  { id: "classes:read", label: "Classes and sections" },
  { id: "attendance:read", label: "Attendance summaries" },
  { id: "results:read", label: "Released results" },
  { id: "fees:read", label: "Fee status (no bank or card data)" },
];
const EVENTS: { id: string; label: string }[] = [
  { id: "student.admitted", label: "A student is added" },
  { id: "attendance.marked", label: "Attendance, daily summary at 8 pm" },
  { id: "result.published", label: "Results are released" },
  { id: "fee.paid", label: "A fee is paid" },
];
const SENT: Record<string, string> = { delivered: "Arrived", dead: "Gave up", pending: "Waiting", failed: "Trying again" };
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "Never");
const event = (e: string) => EVENTS.find((x) => x.id === e)?.label ?? e;
const scope = (s: string) => SCOPES.find((x) => x.id === s)?.label ?? s;
const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
type Act = ReturnType<typeof useAct>;
type Show = (once: { title: string; value: string }) => void;
type Ask = { title: string; text: string; confirm: string; go: () => void };

export function Developer({ site, sso, keys, hooks, deliveries }: { site: string; sso: boolean; keys: KeyRow[]; hooks: HookRow[]; deliveries: DeliveryRow[] }) {
  const act = useAct();
  const [once, setOnce] = useState<{ title: string; value: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const done = () => setAsk(null);
  const url = new Map(hooks.map((h) => [h.id, h.url]));
  // eslint-disable-next-line react-hooks/purity -- whether a key has run out is read as the page is drawn, as before
  const now = Date.now();
  const status = (k: KeyRow) => (k.revoked_at ? "Cancelled" : k.expires_at && Date.parse(k.expires_at) <= now ? "Ran out" : "");
  return (
    <div>
      <SettingsHead title="API and webhooks" actions={<>{sso && <Btn kind="quiet" href="/dashboard/settings/developer/sso">Single sign-on</Btn>}<a className="kc-btn kc-btn-ghost kc-btn-md" href="/api/v1/openapi.json">API description</a><PanelButton kind="secondary" label="How it works"><How site={site} /></PanelButton></>} />
      {once && (
        <section role="status" className="kc-sec mb-7 rounded-[8px] bg-[#f4f4f4] p-5 lg:max-w-[760px]">
          <h2 className="t-h2 mb-1">{once.title}</h2>
          <p className="mb-4">Copy it now. It is shown only this once. CampusTwin keeps only a scrambled form.</p>
          <CopyLine key={once.value} label={once.title} value={once.value} />
          <Btn className="mt-4" onClick={() => setOnce(null)}>I have saved it</Btn>
        </section>
      )}
      <Views label="API and webhooks" items={[
        { id: "keys", label: "Keys", body: (
          <Records label="Keys" none="No keys yet. A key lets another system read CampusTwin." onOpen={() => act.setProblem(null)} right={<PanelButton label="Make a key" icon="plus"><KeyForm act={act} show={setOnce} /></PanelButton>}
            columns={[{ label: "Used by", width: "26%" }, { label: "Key", wide: true }, { label: "Last used" }, { label: "Calls", align: "right" }, { label: "Works until" }, { label: "Status" }]}
            rows={keys.map((k) => ({ id: k.id, name: k.name, cells: [k.name, k.key_hint, when(k.last_used_at), k.total, k.expires_at ? day(k.expires_at) : "No end", status(k) || <State key="s" kind="ok" word="Works" full />],
              body: <Facts facts={[["Key", k.key_hint], ["Can read", k.scopes.map(scope).join(", ")], ["Only from", k.ip_allow?.join(", ")], ["Calls a minute, at most", k.rate_limit], ["Made on", day(k.created_at)], ["Works until", k.expires_at ? day(k.expires_at) : "No end"], ["Last used", when(k.last_used_at)], ["Calls so far", k.total]]} />,
              foot: !status(k) && <Btn kind="danger" onClick={() => { act.setProblem(null); setAsk({ title: `Cancel the key of ${k.name}?`, text: "It stops working at once and cannot be brought back.", confirm: "Cancel this key", go: () => act.run(() => revokeKey(k.id), done, "Key cancelled") }); }}>Cancel this key</Btn> }))} />
        ) },
        { id: "webhooks", label: "Webhooks", body: (
          <Records label="Webhooks" none="No addresses yet. A webhook tells another system when something happens." onOpen={() => act.setProblem(null)} right={<PanelButton label="Add an address" icon="plus"><HookForm act={act} show={setOnce} /></PanelButton>}
            columns={[{ label: "Address", width: "44%" }, { label: "Told when", wide: true }, { label: "Status" }]}
            rows={hooks.map((h) => ({ id: h.id, name: h.description || h.url, cells: [<span key="u" className="break-all">{h.url}{h.description && <small className="block font-normal">{h.description}</small>}</span>, h.events.map(event).join(", "), h.active ? <State key="s" kind="ok" word="On" full /> : h.disabled_reason ? <State key="s" kind="act" word={h.disabled_reason} /> : "Off"],
              body: <HookPanel h={h} act={act} onSecret={() => setAsk({ title: "Make a new signing secret?", text: `The present one stops working at once. ${h.url} must be given the new one.`, confirm: "Make a new one", go: () => { let made = ""; act.run(async () => { const r = await rotateWebhook(h.id); if (r.ok) made = r.data; return r; }, () => { done(); setOnce({ title: `New signing secret for ${h.url}`, value: made }); }, "New secret made"); } })} />,
              foot: <Btn kind="danger" onClick={() => { act.setProblem(null); setAsk({ title: "Remove this address?", text: `${h.url} is no longer told when something happens.`, confirm: "Remove", go: () => act.run(() => removeWebhook(h.id), done, "Address removed") }); }}>Remove</Btn> }))} />
        ) },
        { id: "sent", label: "Sent", body: (
          <Records label="The last 40 messages sent" none="Nothing sent yet." onOpen={() => act.setProblem(null)}
            filters={[{ key: "s", label: "Status", options: [{ value: "", label: "All" }, ...[...new Set(deliveries.map((d) => d.status))].map((v) => ({ value: v, label: SENT[v] ?? v }))] }]}
            columns={[{ label: "What happened", width: "32%" }, { label: "When" }, { label: "Sent to", wide: true }, { label: "Tries", align: "right" }, { label: "Status" }]}
            rows={deliveries.map((d) => ({ id: d.id, name: event(d.event), tags: { s: d.status }, cells: [event(d.event), when(d.created_at), <span key="u" className="break-all">{url.get(d.endpoint_id)}</span>, d.attempts, <State key="s" kind={d.status === "delivered" ? "ok" : d.status === "dead" ? "act" : "word"} word={SENT[d.status] ?? d.status} full />],
              body: <><Facts facts={[["When", when(d.created_at)], ["Arrived", d.delivered_at ? when(d.delivered_at) : null], ["Sent to", url.get(d.endpoint_id)], ["Status", SENT[d.status] ?? d.status], ["Answer", d.http_status], ["Tries", d.attempts], ["What went wrong", d.status !== "delivered" ? d.last_error : null]]} /><Problem act={act} className="mt-4" /></>,
              foot: d.status === "dead" && <Btn disabled={act.pending} onClick={() => act.run(() => redeliver(d.id), undefined, "Sent again")}>Send again</Btn> }))} />
        ) },
      ]} />
      <ConfirmDialog open={!!ask} onClose={() => { act.setProblem(null); done(); }} title={ask?.title ?? ""} confirm={ask?.confirm ?? ""} busy={act.pending} error={act.problem} onConfirm={() => ask?.go()}>{ask?.text}</ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="break-all font-mono text-[13px]">{children}</code>;
function How({ site }: { site: string }) {
  return (
    <div className="space-y-6">
      <div><h3 className="t-h2 mb-1.5">What leaves CampusTwin</h3><p>Other systems can only read. Dates of birth, contacts, ID numbers, health, discipline and bank data are never sent.</p></div>
      <div><h3 className="t-h2 mb-1.5">Using a key</h3><p>Send it as <Code>Authorization: Bearer ctk_...</Code> to <Code>{site}/api/v1/students</Code>. The others are classes, attendance, results and fees. Each key reads only what you ticked, up to its calls a minute.</p></div>
      <div><h3 className="t-h2 mb-1.5">Receiving a webhook</h3><p>CampusTwin sends a JSON POST to your https address. Check it with the signing secret: <Code>X-Eternity-Signature</Code> is <Code>v1=</Code> plus HMAC-SHA256 of <Code>X-Eternity-Timestamp + &quot;.&quot; + body</Code>.</p></div>
      <div><h3 className="t-h2 mb-1.5">If it does not arrive</h3><p>It is tried again for about a day. An address that fails 10 times in a row is switched off.</p></div>
    </div>
  );
}

function KeyForm({ act, show }: { act: Act; show: Show }) {
  const close = useClosePanel();
  const [k, setK] = useState({ name: "", scopes: ["students:read", "classes:read"], ips: "", days: 365, rate: 120 });
  const save = () => { let key = ""; act.run(async () => { const r = await createKey({ name: k.name, scopes: k.scopes, ips: k.ips, days: k.days || null, rate: k.rate }); if (r.ok) key = (r as { data: { key: string } }).data.key; return r; }, () => { show({ title: `Key for ${k.name}`, value: key }); close(); }, "Key made"); };
  return (
    <PanelForm act={act} save="Make the key" working="Making" ready={!!k.name.trim() && k.scopes.length > 0} onSave={save}>
      <Field label="Used by" htmlFor="key-name" hint="Such as Tally ERP."><Input id="key-name" required maxLength={80} value={k.name} onChange={(e) => setK({ ...k, name: e.target.value })} /></Field>
      <fieldset><legend className="kc-label mb-2 font-semibold">Can read</legend>{SCOPES.map((s) => <Checkbox key={s.id} className="flex" label={s.label} checked={k.scopes.includes(s.id)} onChange={() => setK({ ...k, scopes: flip(k.scopes, s.id) })} />)}</fieldset>
      <Field label="Works for" htmlFor="key-days"><Select id="key-days" value={k.days} onChange={(e) => setK({ ...k, days: Number(e.target.value) })}><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>A year</option><option value={730}>Two years</option><option value={0}>No end</option></Select></Field>
      <Field label="Calls a minute, at most" htmlFor="key-rate"><Select id="key-rate" value={k.rate} onChange={(e) => setK({ ...k, rate: Number(e.target.value) })}>{[30, 60, 120, 300, 600].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
      <Field label="Only from these IP addresses" htmlFor="key-ips" hint="Such as 203.0.113.5 or 203.0.113.0/24. Empty: from anywhere."><Input id="key-ips" value={k.ips} onChange={(e) => setK({ ...k, ips: e.target.value })} /></Field>
    </PanelForm>
  );
}

function HookForm({ act, show }: { act: Act; show: Show }) {
  const close = useClosePanel();
  const [w, setW] = useState({ url: "", description: "", events: ["student.admitted", "fee.paid"] });
  const save = () => { let secret = ""; act.run(async () => { const r = await addWebhook(w); if (r.ok) secret = (r as { data: { secret: string } }).data.secret; return r; }, () => { show({ title: `Signing secret for ${w.url}`, value: secret }); close(); }, "Address added"); };
  return (
    <PanelForm act={act} save="Add" ready={!!w.url && w.events.length > 0} onSave={save}>
      <Field label="Address" htmlFor="hook-url"><Input id="hook-url" required type="url" placeholder="https://erp.example.com/campustwin" value={w.url} onChange={(e) => setW({ ...w, url: e.target.value })} /></Field>
      <Field label="What it is" htmlFor="hook-desc"><Input id="hook-desc" maxLength={120} value={w.description} onChange={(e) => setW({ ...w, description: e.target.value })} /></Field>
      <fieldset><legend className="kc-label mb-2 font-semibold">Tell it when</legend>{EVENTS.map((x) => <Checkbox key={x.id} className="flex" label={x.label} checked={w.events.includes(x.id)} onChange={() => setW({ ...w, events: flip(w.events, x.id) })} />)}</fieldset>
    </PanelForm>
  );
}

function HookPanel({ h, act, onSecret }: { h: HookRow; act: Act; onSecret: () => void }) {
  return (
    <div className="space-y-6">
      <Facts facts={[["Address", h.url], ["What it is", h.description], ["Told when", h.events.map(event).join(", ")], ["Signing secret", `Ends in ${h.secret_hint}`], ["Added on", day(h.created_at)]]} />
      <div className="flex items-center gap-4"><span className="mr-auto">Send to this address</span><LiveSwitch checked={h.active} label="Send to this address" save={async (on) => { const r = await setWebhook(h.id, on); return r.ok ? { ok: true } : r; }} askOff={{ title: "Stop sending?", text: `${h.url} is not told anything until you turn it on again.`, confirm: "Turn off" }} /></div>
      {h.disabled_reason && <p className="kc-warn"><Icon name="warning-circle" size={18} />{h.disabled_reason}</p>}
      <div className="flex flex-wrap gap-2"><Btn disabled={act.pending} onClick={() => act.run(() => testWebhook(h.id), undefined, "Test sent")}>Send a test</Btn><Btn disabled={act.pending} onClick={() => { act.setProblem(null); onSecret(); }}>New signing secret</Btn></div>
      <Problem act={act} />
    </div>
  );
}
