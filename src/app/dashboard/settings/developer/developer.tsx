"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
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
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never");

function OnceBox({ title, value, onClose }: { title: string; value: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="rounded-sm border border-gold-300 bg-gold-100 p-3">
      <p className="text-[13px] font-semibold text-ink-900">{title}</p>
      <p className="mt-1 text-[12.5px] text-ink-700">Copy it now. It is shown only this once; CampusTwin keeps only a scrambled form.</p>
      <code className="mt-2 block break-all rounded-sm bg-surface px-2 py-1.5 font-mono text-[13px] text-ink-900">{value}</code>
      <div className="mt-2 flex gap-4 text-[13px]">
        <button type="button" className="font-medium text-gold-700" onClick={() => { void navigator.clipboard.writeText(value).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="font-medium text-ink-700" onClick={onClose}>I have saved it</button>
      </div>
    </div>
  );
}

export function Developer({ site, demo, keys, hooks, deliveries }: { site: string; demo: boolean; keys: KeyRow[]; hooks: HookRow[]; deliveries: DeliveryRow[] }) {
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<{ title: string; value: string } | null>(null);
  const [k, setK] = useState({ name: "", scopes: new Set<string>(["students:read", "classes:read"]), ips: "", days: 365, rate: 120 });
  const [w, setW] = useState({ url: "", description: "", events: new Set<string>(["student.admitted", "fee.paid"]) });

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: (r: unknown) => void) => {
    setProblem(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) { setProblem((r as { error: string }).error); return; }
      after?.(r);
      router.refresh();
    });
  };
  const toggle = (set: Set<string>, v: string) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  return (
    <div className="space-y-5">
      {demo && <p className="text-[13px] text-ink-700">Demo logins can look around but cannot make keys or webhooks.</p>}
      {problem && <p role="alert" className="text-[13px] font-medium text-down">{problem}</p>}
      {shown && <OnceBox title={shown.title} value={shown.value} onClose={() => setShown(null)} />}

      <Card>
        <CardHeader title="API keys" />
        <CardBody>
          <p className="text-[13px] text-ink-700">Send the key as <code className="font-mono">Authorization: Bearer ctk_…</code> to <code className="font-mono">{site}/api/v1/students</code> (also classes, attendance, results, fees). Each key reads only what you tick, at most its limit of calls a minute.</p>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => createKey({ name: k.name, scopes: [...k.scopes], ips: k.ips, days: k.days || null, rate: k.rate }), (r) => {
            const d = (r as { data: { key: string } }).data; setShown({ title: `Key for ${k.name}`, value: d.key }); setK({ ...k, name: "" }); }); }}>
            <Field label="Name" htmlFor={`${id}-kn`} hint="Who uses it, like Tally ERP or State portal sync"><Input id={`${id}-kn`} required maxLength={80} value={k.name} onChange={(e) => setK({ ...k, name: e.target.value })} /></Field>
            <Field label="Expires" htmlFor={`${id}-kd`}>
              <Select id={`${id}-kd`} value={k.days} onChange={(e) => setK({ ...k, days: Number(e.target.value) })}>
                <option value={30}>In 30 days</option><option value={90}>In 90 days</option><option value={365}>In a year</option><option value={730}>In two years</option><option value={0}>Never</option>
              </Select>
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="t-label mb-1.5">Can read</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {SCOPES.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-[13px] text-ink-900"><input type="checkbox" checked={k.scopes.has(s.id)} onChange={() => setK({ ...k, scopes: toggle(k.scopes, s.id) })} />{s.label}</label>
                ))}
              </div>
            </fieldset>
            <Field label="Only from these addresses (optional)" htmlFor={`${id}-ki`} hint="IP addresses or ranges, like 203.0.113.5 or 203.0.113.0/24"><Input id={`${id}-ki`} value={k.ips} onChange={(e) => setK({ ...k, ips: e.target.value })} /></Field>
            <Field label="Calls a minute" htmlFor={`${id}-kr`}>
              <Select id={`${id}-kr`} value={k.rate} onChange={(e) => setK({ ...k, rate: Number(e.target.value) })}>
                {[30, 60, 120, 300, 600].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Field>
            <div className="sm:col-span-2"><Button type="submit" disabled={pending || demo || !k.name.trim() || !k.scopes.size}>Make key</Button></div>
          </form>
          {keys.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]">
                <thead><tr className="text-left text-ink-700"><th className="py-2 font-semibold">Name</th><th className="py-2 font-semibold">Key</th><th className="py-2 font-semibold">Can read</th><th className="py-2 font-semibold">Last used</th><th className="py-2 font-semibold">Status</th><th /></tr></thead>
                <tbody>
                  {keys.map((x) => {
                    const off = !!x.revoked_at || (!!x.expires_at && new Date(x.expires_at) <= new Date());
                    return (
                      <tr key={x.id} className="border-t border-hair align-top">
                        <td className="py-1.5 text-ink-900">{x.name}</td>
                        <td className="py-1.5 font-mono text-ink-700">{x.key_hint}</td>
                        <td className="py-1.5 text-ink-700">{x.scopes.map((s) => s.replace(":read", "")).join(", ")}{x.ip_allow?.length ? ` · from ${x.ip_allow.join(", ")}` : ""}</td>
                        <td className="py-1.5 text-ink-700">{when(x.last_used_at)}{x.total ? ` (${x.total} calls)` : ""}</td>
                        <td className="py-1.5">{x.revoked_at ? <span className="text-ink-500">Revoked</span> : off ? <span className="text-ink-500">Expired</span> : <span className="text-up">Active{x.expires_at ? ` until ${new Date(x.expires_at).toLocaleDateString("en-IN")}` : ""}</span>}</td>
                        <td className="py-1.5 text-right">{!off && <button type="button" disabled={pending || demo} className="font-medium text-down" onClick={() => act(() => revokeKey(x.id))}>Revoke</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Webhooks" />
        <CardBody>
          <p className="text-[13px] text-ink-700">CampusTwin sends a JSON POST to your https address. Check it with the signing secret: <code className="font-mono">X-Eternity-Signature</code> is <code className="font-mono">v1=</code> plus HMAC-SHA256 of <code className="font-mono">X-Eternity-Timestamp + &quot;.&quot; + body</code>. Failed deliveries are retried for about a day; an address that fails 10 times in a row is switched off.</p>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => addWebhook({ url: w.url, description: w.description, events: [...w.events] }), (r) => {
            const d = (r as { data: { secret: string } }).data; setShown({ title: `Signing secret for ${w.url}`, value: d.secret }); setW({ ...w, url: "", description: "" }); }); }}>
            <Field label="Address" htmlFor={`${id}-wu`}><Input id={`${id}-wu`} required type="url" placeholder="https://erp.example.com/campustwin" value={w.url} onChange={(e) => setW({ ...w, url: e.target.value })} /></Field>
            <Field label="Description (optional)" htmlFor={`${id}-wd`}><Input id={`${id}-wd`} maxLength={120} value={w.description} onChange={(e) => setW({ ...w, description: e.target.value })} /></Field>
            <fieldset className="sm:col-span-2">
              <legend className="t-label mb-1.5">Send when</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {EVENTS.map((ev) => <label key={ev.id} className="flex items-center gap-2 text-[13px] text-ink-900"><input type="checkbox" checked={w.events.has(ev.id)} onChange={() => setW({ ...w, events: toggle(w.events, ev.id) })} />{ev.label}</label>)}
              </div>
            </fieldset>
            <div className="sm:col-span-2"><Button type="submit" disabled={pending || demo || !w.url || !w.events.size}>Add address</Button></div>
          </form>
          {hooks.length > 0 && (
            <ul className="mt-5 divide-y divide-hair rounded-sm border border-hair">
              {hooks.map((h) => (
                <li key={h.id} className="px-3 py-2 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-medium text-ink-900">{h.url}</span>
                    <span className={h.active ? "text-up" : "text-ink-500"}>{h.active ? "On" : "Off"}{h.disabled_reason ? `: ${h.disabled_reason}` : ""}</span>
                  </div>
                  <p className="text-ink-700">{h.events.map((e) => EVENTS.find((x) => x.id === e)?.label ?? e).join(" · ")}{h.description ? ` · ${h.description}` : ""} · secret ends …{h.secret_hint}</p>
                  <div className="mt-1 flex flex-wrap gap-4">
                    <button type="button" disabled={pending || demo} className="font-medium text-gold-700" onClick={() => act(() => testWebhook(h.id))}>Send a test</button>
                    <button type="button" disabled={pending || demo} className="font-medium text-gold-700" onClick={() => act(() => setWebhook(h.id, !h.active))}>{h.active ? "Switch off" : "Switch on"}</button>
                    <button type="button" disabled={pending || demo} className="font-medium text-gold-700" onClick={() => act(() => rotateWebhook(h.id), (r) => setShown({ title: `New signing secret for ${h.url}`, value: (r as { data: string }).data }))}>New secret</button>
                    <button type="button" disabled={pending || demo} className="font-medium text-down" onClick={() => act(() => removeWebhook(h.id))}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {deliveries.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <p className="t-label mb-1.5">Recent deliveries</p>
              <table className="w-full min-w-[640px] text-[13px]">
                <thead><tr className="text-left text-ink-700"><th className="py-1.5 font-semibold">When</th><th className="py-1.5 font-semibold">Event</th><th className="py-1.5 font-semibold">Status</th><th className="py-1.5 font-semibold">Tries</th><th /></tr></thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id} className="border-t border-hair">
                      <td className="py-1.5 text-ink-700">{when(d.created_at)}</td>
                      <td className="py-1.5 text-ink-900">{d.event}</td>
                      <td className={`py-1.5 ${d.status === "delivered" ? "text-up" : d.status === "dead" ? "text-down" : "text-ink-700"}`}>{d.status}{d.http_status ? ` (${d.http_status})` : ""}{d.last_error && d.status !== "delivered" ? ` · ${d.last_error}` : ""}</td>
                      <td className="py-1.5 tabular">{d.attempts}</td>
                      <td className="py-1.5 text-right">{d.status === "dead" && <button type="button" disabled={pending || demo} className="font-medium text-gold-700" onClick={() => act(() => redeliver(d.id))}>Send again</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
