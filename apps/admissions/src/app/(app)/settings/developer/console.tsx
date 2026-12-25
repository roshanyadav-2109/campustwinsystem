"use client";
// The developer console (25 Dec 2026): API tokens made the way Cloudflare's "Create API Token" page does it (name, permissions,
// IP filtering, TTL, summary), the request log, webhooks and how to connect. This file is the same in every Eternity product;
// what differs comes in as `product` (from page.tsx) and ./actions.
import { useEffect, useState, useTransition, type ReactNode } from "react";
import * as api from "./actions";

export type Endpoint = { method: string; path: string; scope: string };
export type Feature = { label: string; read?: string; write?: string };
export type Product = {
  name: string;
  features: Feature[];
  templates: { name: string; about: string; scopes: string[] }[];
  events: { code: string; note: string }[];
  endpoints: Endpoint[];
  origin: string;
  rate: { editable: boolean; default: number };
  locked?: Record<string, string>;
  links?: { href: string; label: string }[];
  sweep?: boolean;
};
export type Token = {
  id: number; name: string; key_hint: string; scopes: string[]; ip_allow: string[] | null; starts_at: string | null; expires_at: string | null;
  revoked_at: string | null; rate_limit: number; created_at: string; last_used_at: string | null; last_ip: string | null; requests_7d: number;
  used: { method: string; path: string }[];
};
export type Request = { id: number; key_id: number; at: string; method: string; path: string; status: number; ms: number; ip: string | null };
export type Hook = { id: number; url: string; description: string | null; events: string[]; secret_hint: string; active: boolean; fail_streak: number; disabled_reason: string | null };
export type Delivery = { id: number; endpoint_id: number; event: string; status: string; attempts: number; http_status: number | null; last_error: string | null; created_at: string; next_attempt_at: string | null };
export type ConsoleData = { keys: Token[]; requests: Request[]; hooks: Hook[]; deliveries: Delivery[] };
export type Result = { error?: string; ok?: string; secret?: string };

const primary = "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[linear-gradient(180deg,#4a4d54_0%,#25272c_48%,#141518_100%)] px-3.5 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-1px_0_rgba(0,0,0,0.4),0_1px_2px_rgba(0,0,0,0.25)] transition-[filter] hover:brightness-125 disabled:opacity-50";
const ghost = "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-[#d9dce1] bg-white px-3.5 text-[13px] font-medium text-[#14161a] hover:bg-[#f4f5f7] disabled:opacity-50";
const link = "text-[13px] font-medium text-[#1a56db] hover:underline disabled:opacity-50";
const input = "h-9 w-full min-w-0 rounded-[8px] border border-[#d9dce1] bg-white px-2.5 text-[13.5px] text-[#14161a] outline-none placeholder:text-[#9aa0aa] focus:border-[#14161a]";
const card = "rounded-[10px] bg-[#f4f5f7] p-4";
const h2 = "text-[16px] font-semibold leading-6 text-[#14161a]";
const label = "mb-1 block text-[12.5px] font-medium text-[#3f444d]";
const muted = "text-[#6b7280]";
const mono = "font-mono text-[12px]";
const th = "whitespace-nowrap border border-[#e5e7eb] px-3 py-2 text-left text-[12.5px] font-semibold text-[#14161a]";
const td = "border border-[#e5e7eb] px-3 py-2 align-top text-[13px] text-[#3f444d]";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// India time, written by hand so the server and the browser print the same text
const ist = (ts: string) => new Date(Date.parse(ts) + 330 * 60000);
const two = (n: number) => String(n).padStart(2, "0");
const day = (ts: string) => { const d = ist(ts); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const stamp = (ts: string | null, never = "Never") => { if (!ts) return never; const d = ist(ts); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`; };
const isoDay = (ms: number) => new Date(ms + 330 * 60000).toISOString().slice(0, 10);

type Level = "read" | "rw" | "write";
const LEVEL: Record<Level, string> = { read: "Read", rw: "Read and write", write: "Write only" };
const scopesOf = (f: Feature, l: Level) => [l !== "write" ? f.read : undefined, l !== "read" ? f.write : undefined].filter(Boolean) as string[];
const levelsOf = (f: Feature): Level[] => (f.read && f.write ? ["read", "rw", "write"] : f.read ? ["read"] : ["write"]);
function rowsFor(p: Product, scopes: string[]) {
  return p.features.flatMap((f) => {
    const r = !!f.read && scopes.includes(f.read), w = !!f.write && scopes.includes(f.write);
    return r || w ? [{ feature: f.label, level: (r && w ? "rw" : r ? "read" : "write") as Level }] : [];
  });
}
const summaryOf = (p: Product, scopes: string[]) => rowsFor(p, scopes).map((r) => ({ feature: r.feature, level: LEVEL[r.level], scopes: scopesOf(p.features.find((f) => f.label === r.feature)!, r.level) }));
const scopeLabel = (p: Product, scope: string) => {
  const f = p.features.find((x) => x.read === scope || x.write === scope);
  return f ? `${f.label}: ${f.write === scope ? "Write" : "Read"}` : scope;
};
const endpointsOf = (p: Product, scope: string) => p.endpoints.filter((e) => e.scope === scope).map((e) => `${e.method} /api/v1${e.path}`);
function statusOf(k: Token, now: number): { word: string; dot: string } {
  if (k.revoked_at) return { word: "Revoked", dot: "#9aa0aa" };
  if (k.expires_at && Date.parse(k.expires_at) <= now) return { word: "Expired", dot: "#dc2626" };
  if (k.starts_at && Date.parse(k.starts_at) > now) return { word: "Not yet active", dot: "#d97706" };
  return { word: "Active", dot: "#16a34a" };
}

// the apps' stylesheets add an asterisk to required fields unless the label already holds one marked like this
const Req = () => <span aria-hidden="true" className="text-[#dc2626]"> *</span>;
const Dot = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />{children}</span>
);
const Code = ({ status }: { status: number }) => (
  <span className={`${mono} rounded-[5px] px-1.5 py-0.5 font-semibold ${status < 300 ? "bg-[#dcfce7] text-[#166534]" : status === 401 || status === 403 || status >= 500 ? "bg-[#fee2e2] text-[#991b1b]" : "bg-[#fef3c7] text-[#92400e]"}`}>{status}</span>
);
const Grid = ({ head, children, empty }: { head: string[]; children: ReactNode; empty?: string | false }) => (
  <div className="overflow-x-auto">
    <table className="w-full border-collapse">
      <thead><tr>{head.map((h, i) => <th key={h + i} scope="col" className={th}>{h}</th>)}</tr></thead>
      <tbody>{empty ? <tr><td colSpan={head.length} className={`${td} py-8 text-center ${muted}`}>{empty}</td></tr> : children}</tbody>
    </table>
  </div>
);

function CopyBox({ text, name }: { text: string; name: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-[8px] bg-white p-2.5">
      <code aria-label={name} className={`${mono} min-w-0 flex-1 whitespace-pre-wrap break-all leading-5 text-[#14161a]`}>{text}</code>
      <button type="button" className={link} onClick={() => { void navigator.clipboard?.writeText(text).then(() => setDone(true)); }}>{done ? "Copied" : "Copy"}</button>
    </div>
  );
}

// one busy flag and one message line for every button on the page
function useRun() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(""), 3500); return () => clearTimeout(t); }, [said]);
  const run = (go: () => Promise<Result>, then?: (r: Result) => void) => start(async () => {
    setError("");
    const r = await go();
    if (r.error) { setError(r.error); return; }
    if (r.ok) setSaid(r.ok);
    then?.(r);
  });
  return { pending, error, said, run, clear: () => setError("") };
}
type Run = ReturnType<typeof useRun>;

function Secret({ product, secret, onClose }: { product: Product; secret: { title: string; value: string; token: boolean }; onClose: () => void }) {
  return (
    <section role="status" className={`${card} mb-5 space-y-3`}>
      <h2 className={h2}>{secret.title}</h2>
      <p className="text-[13px] text-[#3f444d]">Copy it now. You will not see it again.</p>
      <CopyBox key={secret.value} name={secret.title} text={secret.value} />
      {secret.token && <><p className={label}>Test this token</p><CopyBox key={secret.value + "c"} name="Test command" text={`curl -H "Authorization: Bearer ${secret.value}" ${product.origin}/api/v1/whoami`} /></>}
      <button type="button" className={ghost} onClick={onClose}>I have saved it</button>
    </section>
  );
}

function CreateToken({ product, now, run, onDone, onCancel }: { product: Product; now: number; run: Run; onDone: (name: string, secret: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [rows, setRows] = useState<{ feature: string; level: Level }[]>([{ feature: "", level: "read" }]);
  const [ips, setIps] = useState("");
  const [start, setStart] = useState(isoDay(now));
  const [end, setEnd] = useState(isoDay(now + 90 * 86400000));
  const [rate, setRate] = useState(product.rate.default);
  const [step, setStep] = useState<"form" | "summary">("form");
  const [problem, setProblem] = useState("");
  const scopes = [...new Set(rows.flatMap((r) => { const f = product.features.find((x) => x.label === r.feature); return f ? scopesOf(f, r.level) : []; }))];
  const blocked = scopes.filter((s) => product.locked?.[s]);
  const set = (i: number, v: Partial<{ feature: string; level: Level }>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const review = () => {
    const bad = !name.trim() ? "Give the token a name." : !scopes.length ? "Add at least one permission." : blocked.length ? product.locked![blocked[0]]! : !end || end < isoDay(now) || end < start ? "The end date must be after the start date and not in the past." : "";
    setProblem(bad);
    if (!bad) { run.clear(); setStep("summary"); }
  };
  const create = () => run.run(() => api.createToken({ name, scopes, ips, start, end, rate }), (r) => onDone(name, r.secret ?? ""));
  const ipList = ips.split(/[\s,]+/).filter(Boolean);

  if (step === "summary") return (
    <div className="space-y-4">
      <h2 className={h2}>{name} token summary</h2>
      <Grid head={["Permission", "Access"]}>
        {summaryOf(product, scopes).map((s) => (
          <tr key={s.feature}><td className={td}>{product.name}: {s.feature}</td><td className={td}>{s.level}</td></tr>
        ))}
      </Grid>
      <Grid head={["Setting", "Value"]}>
        <tr><td className={td}>Client IP address filtering</td><td className={td}>{ipList.length ? <span className={mono}>{ipList.join(", ")}</span> : "Any address"}</td></tr>
        <tr><td className={td}>TTL</td><td className={td}>{day(start + "T00:00:00+05:30")} to {day(end + "T23:59:59+05:30")}</td></tr>
        <tr><td className={td}>Rate limit</td><td className={td}>{rate} requests a minute</td></tr>
      </Grid>
      {run.error && <p role="alert" className="text-[13px] text-[#b91c1c]">{run.error}</p>}
      <div className="flex gap-2">
        <button type="button" className={primary} disabled={run.pending} onClick={create}>{run.pending ? "Creating" : "Create token"}</button>
        <button type="button" className={ghost} disabled={run.pending} onClick={() => setStep("form")}>Back</button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className={`${h2} mb-3`}>API token templates</h2>
        <Grid head={["Template", "Includes", ""]}>
          {product.templates.map((t) => (
            <tr key={t.name}><td className={`${td} font-medium text-[#14161a]`}>{t.name}</td><td className={td}>{t.about}</td>
              <td className={`${td} w-px whitespace-nowrap`}><button type="button" className={link} onClick={() => { setRows(rowsFor(product, t.scopes.filter((s) => !product.locked?.[s]))); if (!name) setName(t.name); setProblem(""); }}>Use template</button></td></tr>
          ))}
        </Grid>
      </div>
      <div>
        <label htmlFor="tk-name" className={label}>Token name<Req /></label>
        <input id="tk-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={input} />
      </div>
      <fieldset>
        <legend className={`${h2} mb-2`}>Permissions<Req /></legend>
        <div className="space-y-2">
          {rows.map((r, i) => {
            const f = product.features.find((x) => x.label === r.feature);
            return (
              <div key={i}>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Feature" className={`${input} min-w-0 flex-1`} value={r.feature} onChange={(e) => { const next = product.features.find((x) => x.label === e.target.value); set(i, { feature: e.target.value, level: next ? levelsOf(next)[0] : "read" }); }}>
                    <option value="">Select a feature</option>
                    {product.features.map((x) => {
                      const shut = levelsOf(x).every((l) => scopesOf(x, l).some((s) => product.locked?.[s]));
                      return <option key={x.label} value={x.label} disabled={shut || (x.label !== r.feature && rows.some((o) => o.feature === x.label))}>{x.label}</option>;
                    })}
                  </select>
                  <select aria-label="Access" className={`${input} !w-[220px] shrink-0`} value={r.level} disabled={!f} onChange={(e) => set(i, { level: e.target.value as Level })}>
                    {(f ? levelsOf(f) : (["read"] as Level[])).map((l) => <option key={l} value={l}>{LEVEL[l]}</option>)}
                  </select>
                  {rows.length > 1 && <button type="button" className={`${link} !text-[#6b7280]`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}
                </div>
              </div>
            );
          })}
        </div>
        <button type="button" className={`${link} mt-2`} disabled={rows.length >= product.features.length} onClick={() => setRows([...rows, { feature: "", level: "read" }])}>+ Add more</button>
      </fieldset>
      <div>
        <h2 className={`${h2} mb-1`}>Client IP address filtering</h2>
        <label htmlFor="tk-ips" className={label}>IP addresses or ranges (optional)</label>
        <input id="tk-ips" value={ips} onChange={(e) => setIps(e.target.value)} placeholder="203.0.113.5, 198.51.100.0/24" className={input} />
      </div>
      <div>
        <h2 className={`${h2} mb-1`}>TTL</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="tk-start" className={label}>Start date<Req /></label><input id="tk-start" type="date" required value={start} min={isoDay(now)} onChange={(e) => setStart(e.target.value)} className={`${input} !w-[170px]`} /></div>
          <div><label htmlFor="tk-end" className={label}>End date<Req /></label><input id="tk-end" type="date" required value={end} min={start} max={isoDay(now + 729 * 86400000)} onChange={(e) => setEnd(e.target.value)} className={`${input} !w-[170px]`} /></div>
          <div className="flex gap-1.5">
            {[30, 90, 365].map((n) => {
              const v = isoDay(Date.parse(start + "T12:00:00+05:30") + n * 86400000);
              return <button key={n} type="button" aria-pressed={end === v} onClick={() => setEnd(v)} className={`h-9 rounded-full px-3 text-[13px] ${end === v ? "bg-[#14161a] text-white" : "bg-[#f4f5f7] text-[#14161a] hover:bg-[#e9ebee]"}`}>{n} days</button>;
            })}
          </div>
        </div>
      </div>
      {product.rate.editable && (
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-[#3f444d]">More</summary>
          <div className="mt-2"><label htmlFor="tk-rate" className={label}>Requests a minute</label><input id="tk-rate" type="number" min={10} max={3000} value={rate} onChange={(e) => setRate(Number(e.target.value))} className={`${input} !w-[160px]`} /></div>
        </details>
      )}
      {problem && <p role="alert" className="text-[13px] text-[#b91c1c]">{problem}</p>}
      <div className="flex gap-2">
        <button type="button" className={primary} onClick={review}>Continue to summary</button>
        <button type="button" className={ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function RequestLog({ rows, names, empty }: { rows: Request[]; names?: Map<number, string>; empty: string }) {
  return (
    <Grid head={["Time", "Request", "Status", "Duration", ...(names ? ["Token"] : []), "IP address"]} empty={!rows.length && empty}>
      {rows.map((r) => (
        <tr key={r.id}>
          <td className={`${td} whitespace-nowrap`}>{stamp(r.at)}</td>
          <td className={`${td} ${mono} break-all`}><span className="font-semibold text-[#14161a]">{r.method}</span> /api/v1{r.path}</td>
          <td className={td}><Code status={r.status} /></td>
          <td className={`${td} whitespace-nowrap tabular-nums`}>{r.ms} ms</td>
          {names && <td className={td}>{names.get(r.key_id) ?? "Removed"}</td>}
          <td className={`${td} ${mono}`}>{r.ip}</td>
        </tr>
      ))}
    </Grid>
  );
}

function TokenPanel({ product, token, requests, now, run, onClose, onRoll, onRevoke }: { product: Product; token: Token; requests: Request[]; now: number; run: Run; onClose: () => void; onRoll: () => void; onRevoke: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  const status = statusOf(token, now);
  const used = new Set(token.used.map((u) => product.endpoints.find((e) => e.method === u.method && e.path === u.path)?.scope).filter(Boolean));
  // a scope with no endpoint of its own (it only adds fields to another answer) cannot be seen in the log, so it is never called unused
  const unused = token.used.length ? token.scopes.filter((s) => !used.has(s) && endpointsOf(product, s).length) : [];
  const keep = token.scopes.filter((s) => !unused.includes(s));
  const live = status.word === "Active" || status.word === "Not yet active";
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-label={`Token ${token.name}`}>
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-[720px] max-w-full flex-col gap-6 overflow-y-auto bg-white p-6 shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
        <div className="flex items-start gap-3">
          <div className="min-w-0"><h2 className="break-words text-[18px] font-semibold text-[#14161a]">{token.name}</h2><p className={`${mono} ${muted}`}>{token.key_hint.replace("...", "…")}</p></div>
          <button type="button" onClick={onClose} className="ml-auto rounded-[8px] px-2 py-1 text-[13px] hover:bg-[#f4f5f7]">Close</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["Status", <Dot key="s" color={status.dot}>{status.word}</Dot>], ["Expires", token.expires_at ? day(token.expires_at) : "Never"], ["Last used", stamp(token.last_used_at)],
            ["Requests, 7 days", token.requests_7d], ["IP filtering", token.ip_allow?.join(", ") || "Any address"], ["Rate limit", `${token.rate_limit} a minute`]] as [string, ReactNode][]).map(([k, v]) => (
            <div key={k} className="rounded-[10px] bg-[#f4f5f7] px-3 py-2"><p className={`text-[12px] ${muted}`}>{k}</p><p className="break-words text-[13.5px] text-[#14161a]">{v}</p></div>
          ))}
        </div>
        <div>
          <h3 className={`${h2} mb-2`}>Permissions</h3>
          <Grid head={["Permission", "Endpoints"]}>
            {token.scopes.map((s) => (
              <tr key={s}><td className={`${td} text-[#14161a]`}>{scopeLabel(product, s)}</td><td className={`${td} ${mono}`}>{endpointsOf(product, s).map((e) => <div key={e} className="break-all">{e}</div>)}{!endpointsOf(product, s).length && <span className="font-sans">Adds fields to other responses</span>}</td></tr>
            ))}
          </Grid>
        </div>
        <div className={card}>
          <h3 className="text-[14px] font-semibold text-[#14161a]">Unused permissions (30 days)</h3>
          {!token.used.length ? <p className={`mt-1 text-[13px] ${muted}`}>No successful requests recorded in the last 30 days.</p>
            : !unused.length ? <p className={`mt-1 text-[13px] ${muted}`}>Every permission was used.</p>
              : (
                <>
                  <p className="mt-1 break-words text-[13.5px] text-[#14161a]">{unused.map((u) => scopeLabel(product, u)).join(", ")}</p>
                  {live && keep.length > 0 && <button type="button" className={`${ghost} mt-3`} disabled={run.pending} onClick={() => run.run(() => api.narrowToken(token.id, keep))}>Remove unused permissions</button>}
                </>
              )}
          {run.error && <p role="alert" className="mt-2 text-[13px] text-[#b91c1c]">{run.error}</p>}
        </div>
        <div>
          <h3 className={`${h2} mb-2`}>Recent requests</h3>
          <RequestLog rows={requests.filter((r) => r.key_id === token.id).slice(0, 50)} empty="No requests yet." />
        </div>
        {!token.revoked_at && (
          <div className="flex gap-2">
            {live && <button type="button" className={ghost} onClick={onRoll}>Roll</button>}
            <button type="button" className={`${ghost} !text-[#b91c1c]`} onClick={onRevoke}>Revoke</button>
          </div>
        )}
      </aside>
    </div>
  );
}

type Ask = { title: string; text: string; confirm: string; go: () => Promise<Result>; then?: (r: Result) => void };

export function DeveloperConsole({ product, data, now }: { product: Product; data: ConsoleData; now: number }) {
  const [tab, setTab] = useState<"tokens" | "activity" | "webhooks">("tokens");
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<{ title: string; value: string; token: boolean } | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ id: number; top: number; right: number } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [byToken, setByToken] = useState(0);
  const [byResult, setByResult] = useState("");
  const run = useRun();
  const { keys, requests, hooks, deliveries } = data;
  const names = new Map(keys.map((k) => [k.id, k.name]));
  const hookUrl = new Map(hooks.map((h) => [h.id, h.url]));
  const viewed = keys.find((k) => k.id === view);
  const inMenu = keys.find((k) => k.id === menu?.id);
  const shown = requests.filter((r) => (!byToken || r.key_id === byToken) && (!byResult || (byResult === "ok" ? r.status < 400 : r.status >= 400)));
  const roll = (k: Token) => setAsk({ title: `Roll ${k.name}?`, text: "A new secret is made with the same permissions. The current one stops working at once.", confirm: "Roll token", go: () => api.rollToken(k.id), then: (r) => { setView(null); setTab("tokens"); setSecret({ title: `New secret for ${k.name}`, value: r.secret ?? "", token: true }); } });
  const revoke = (k: Token) => setAsk({ title: `Revoke ${k.name}?`, text: "It stops working at once and cannot be restored.", confirm: "Revoke token", go: () => api.revokeToken(k.id) });

  return (
    <div className="min-w-0 text-[#14161a]">
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        {([["tokens", "API tokens"], ["activity", "Activity"], ["webhooks", "Webhooks"]] as const).map(([id, t]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); run.clear(); }} className={`h-9 rounded-full px-4 text-[13.5px] font-medium ${tab === id ? "bg-[#14161a] text-white" : "bg-[#f4f5f7] hover:bg-[#e9ebee]"}`}>{t}</button>
        ))}
        <span className="ml-auto flex flex-wrap items-center gap-4">{product.links?.map((l) => <a key={l.href} href={l.href} className={link}>{l.label}</a>)}</span>
      </div>

      {secret && <Secret product={product} secret={secret} onClose={() => setSecret(null)} />}

      {tab === "tokens" && (creating ? (
        <CreateToken product={product} now={now} run={run} onCancel={() => { setCreating(false); run.clear(); }} onDone={(n, v) => { setCreating(false); setSecret({ title: `Token created: ${n}`, value: v, token: true }); window.scrollTo({ top: 0 }); }} />
      ) : (
        <section>
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 className={h2}>API tokens</h2>
            <button type="button" className={primary} onClick={() => { run.clear(); setSecret(null); setCreating(true); }}>Create token</button>
          </div>
          <Grid head={["Name", "Permissions", "Last used", "Expires", "Status", ""]} empty={!keys.length && "No API tokens yet."}>
            {keys.map((k) => {
              const s = statusOf(k, now);
              return (
                <tr key={k.id}>
                  <td className={td}><button type="button" className="text-left font-medium text-[#14161a] hover:underline" onClick={() => setView(k.id)}>{k.name}</button><div className={`${mono} ${muted}`}>{k.key_hint.replace("...", "…")}</div></td>
                  <td className={td} title={k.scopes.join("\n")}>{summaryOf(product, k.scopes).map((x) => `${x.feature}: ${x.level}`).join(", ")}</td>
                  <td className={`${td} whitespace-nowrap`}>{stamp(k.last_used_at)}<div className={`text-[12px] ${muted}`}>{k.requests_7d} in 7 days</div></td>
                  <td className={`${td} whitespace-nowrap`}>{k.expires_at ? day(k.expires_at) : "Never"}</td>
                  <td className={td}><Dot color={s.dot}>{s.word}</Dot></td>
                  <td className={`${td} w-px`}>
                    <button type="button" aria-label={`Actions for ${k.name}`} aria-haspopup="menu" className="rounded-[6px] px-2 text-[16px] leading-6 hover:bg-[#f4f5f7]" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ id: k.id, top: r.bottom + 4, right: window.innerWidth - r.right }); }}>⋯</button>
                  </td>
                </tr>
              );
            })}
          </Grid>
        </section>
      ))}

      {tab === "activity" && (
        <div className="space-y-8">
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className={h2}>Requests</h2>
              <div className="flex gap-2">
                <select aria-label="Token" className={`${input} !w-[200px]`} value={byToken} onChange={(e) => setByToken(Number(e.target.value))}><option value={0}>All tokens</option>{keys.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                <select aria-label="Result" className={`${input} !w-[140px]`} value={byResult} onChange={(e) => setByResult(e.target.value)}><option value="">All results</option><option value="ok">Succeeded</option><option value="failed">Failed</option></select>
              </div>
            </div>
            <RequestLog rows={shown} names={names} empty="No requests recorded." />
          </section>
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className={h2}>Webhook deliveries</h2>
              {product.sweep && <button type="button" className={ghost} disabled={run.pending} onClick={() => run.run(() => api.sweep())}>Deliver now</button>}
            </div>
            {run.error && <p role="alert" className="mb-2 text-[13px] text-[#b91c1c]">{run.error}</p>}
            <Grid head={["Time", "Event", "Endpoint", "HTTP status", "Attempts", "Next retry", ""]} empty={!deliveries.length && "No deliveries yet."}>
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className={`${td} whitespace-nowrap`}>{stamp(d.created_at)}</td>
                  <td className={`${td} ${mono}`}>{d.event}</td>
                  <td className={`${td} break-all`}>{hookUrl.get(d.endpoint_id) ?? "Removed"}</td>
                  <td className={td}>{d.http_status ? <Code status={d.http_status} /> : <Dot color={d.status === "dead" ? "#dc2626" : "#d97706"}>{d.status === "dead" ? "Failed" : "Pending"}</Dot>}{d.status !== "delivered" && d.last_error && <div className={`text-[12px] ${muted}`}>{d.last_error}</div>}</td>
                  <td className={`${td} tabular-nums`}>{d.attempts}</td>
                  <td className={`${td} whitespace-nowrap`}>{d.status === "pending" && d.attempts > 0 && d.next_attempt_at ? stamp(d.next_attempt_at) : ""}</td>
                  <td className={`${td} w-px whitespace-nowrap`}>{d.status === "dead" && <button type="button" className={link} disabled={run.pending} onClick={() => run.run(() => api.redeliver(d.id))}>Resend</button>}</td>
                </tr>
              ))}
            </Grid>
          </section>
        </div>
      )}

      {tab === "webhooks" && <Webhooks product={product} hooks={hooks} run={run} ask={setAsk} onSecret={(title, value) => { setSecret({ title, value, token: false }); window.scrollTo({ top: 0 }); }} />}

      {!creating && (
        <section className={`${card} mt-8 space-y-3`}>
          <h2 className={h2}>Connect</h2>
          <div><p className={label}>Base URL</p><CopyBox name="Base URL" text={`${product.origin}/api/v1`} /></div>
          <div><p className={label}>Authentication header</p><CopyBox name="Header" text="Authorization: Bearer <token>" /></div>
          <div><p className={label}>Example</p><CopyBox name="Example request" text={`curl -H "Authorization: Bearer <token>" ${product.origin}/api/v1/whoami`} /></div>
          <p className="text-[13px] text-[#3f444d]">Rate limit: {product.rate.default} requests a minute per token. Over it the API answers 429 with Retry-After.</p>
          <p><a className={link} href="/api/v1/openapi.json">openapi.json</a></p>
        </section>
      )}

      {menu && inMenu && (
        <div className="fixed inset-0 z-40" onClick={() => setMenu(null)}>
          <div role="menu" className="fixed w-[140px] rounded-[10px] bg-white p-1 shadow-[0_8px_28px_rgba(0,0,0,0.18)]" style={{ top: menu.top, right: menu.right }}>
            {([["View", () => setView(inMenu.id)], ...(!inMenu.revoked_at && ["Active", "Not yet active"].includes(statusOf(inMenu, now).word) ? [["Roll", () => roll(inMenu)]] : []), ...(!inMenu.revoked_at ? [["Revoke", () => revoke(inMenu)]] : [])] as [string, () => void][]).map(([t, go]) => (
              <button key={t} role="menuitem" type="button" onClick={go} className={`block w-full rounded-[7px] px-3 py-1.5 text-left text-[13px] hover:bg-[#f4f5f7] ${t === "Revoke" ? "text-[#b91c1c]" : ""}`}>{t}</button>
            ))}
          </div>
        </div>
      )}

      {viewed && <TokenPanel product={product} token={viewed} requests={requests} now={now} run={run} onClose={() => { setView(null); run.clear(); }} onRoll={() => roll(viewed)} onRevoke={() => revoke(viewed)} />}

      {ask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="alertdialog" aria-label={ask.title}>
          <div className="absolute inset-0 bg-black/30" onClick={() => { setAsk(null); run.clear(); }} />
          <div className="relative w-[420px] max-w-full rounded-[12px] bg-white p-5 shadow-[0_16px_48px_rgba(0,0,0,0.22)]">
            <h2 className={h2}>{ask.title}</h2>
            <p className="mt-2 break-words text-[13.5px] text-[#3f444d]">{ask.text}</p>
            {run.error && <p role="alert" className="mt-2 text-[13px] text-[#b91c1c]">{run.error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={ghost} onClick={() => { setAsk(null); run.clear(); }}>Cancel</button>
              <button type="button" className={primary} disabled={run.pending} onClick={() => run.run(ask.go, (r) => { setAsk(null); ask.then?.(r); })}>{ask.confirm}</button>
            </div>
          </div>
        </div>
      )}

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex justify-center px-4">
        {run.said && <p role="status" className="rounded-[8px] bg-[#14161a] px-4 py-2 text-[13.5px] font-medium text-white">{run.said}</p>}
      </div>
    </div>
  );
}

function Webhooks({ product, hooks, run, ask, onSecret }: { product: Product; hooks: Hook[]; run: Run; ask: (a: Ask) => void; onSecret: (title: string, value: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [desc, setDesc] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const add = () => run.run(() => api.addEndpoint({ url, desc, events }), (r) => { setAdding(false); onSecret(`Signing secret for ${url}`, r.secret ?? ""); setUrl(""); setDesc(""); setEvents([]); });
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className={h2}>Endpoints</h2>
        <button type="button" className={primary} onClick={() => { run.clear(); setAdding(!adding); }}>Add endpoint</button>
      </div>
      {adding && (
        <form className={`${card} mb-4 space-y-3`} onSubmit={(e) => { e.preventDefault(); add(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="wh-url" className={label}>Endpoint URL<Req /></label><input id="wh-url" type="url" required maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhooks" className={input} /></div>
            <div><label htmlFor="wh-desc" className={label}>Description</label><input id="wh-desc" maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)} className={input} /></div>
          </div>
          <fieldset>
            <legend className={label}>Events<Req /></legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {product.events.map((e) => (
                <label key={e.code} className="flex items-start gap-2" title={e.note}>
                  <input type="checkbox" className="mt-0.5" checked={events.includes(e.code)} onChange={() => setEvents(events.includes(e.code) ? events.filter((x) => x !== e.code) : [...events, e.code])} />
                  <span className={`${mono} text-[#14161a]`}>{e.code}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2"><button type="submit" className={primary} disabled={run.pending || !events.length}>Add endpoint</button><button type="button" className={ghost} onClick={() => setAdding(false)}>Cancel</button></div>
        </form>
      )}
      {run.error && <p role="alert" className="mb-2 text-[13px] text-[#b91c1c]">{run.error}</p>}
      <Grid head={["Endpoint URL", "Events", "Status", ""]} empty={!hooks.length && "No webhook endpoints yet."}>
        {hooks.map((h) => (
          <tr key={h.id}>
            <td className={td}><span className="break-all text-[#14161a]">{h.url}</span>{h.description && <div className={`text-[12px] ${muted}`}>{h.description}</div>}<div className={`${mono} ${muted}`}>whsec_…{h.secret_hint}</div></td>
            <td className={`${td} ${mono}`}>{h.events.map((e) => <div key={e}>{e}</div>)}</td>
            <td className={td}><Dot color={!h.active ? "#dc2626" : h.fail_streak ? "#d97706" : "#16a34a"}>{!h.active ? "Disabled" : h.fail_streak ? `${h.fail_streak} failing` : "Enabled"}</Dot>{h.disabled_reason && <div className={`text-[12px] ${muted}`}>{h.disabled_reason}</div>}</td>
            <td className={`${td} w-px whitespace-nowrap`}>
              <div className="flex flex-col items-start gap-1">
                <button type="button" className={link} disabled={run.pending} onClick={() => run.run(() => api.testEndpoint(h.id))}>Send test event</button>
                <button type="button" className={link} disabled={run.pending} onClick={() => run.run(() => api.setEndpoint(h.id, !h.active))}>{h.active ? "Disable" : "Enable"}</button>
                <button type="button" className={link} onClick={() => ask({ title: "Roll the signing secret?", text: `The current secret of ${h.url} stops working at once.`, confirm: "Roll secret", go: () => api.rotateSecret(h.id), then: (r) => onSecret(`New signing secret for ${h.url}`, r.secret ?? "") })}>Roll secret</button>
                <button type="button" className={`${link} !text-[#b91c1c]`} onClick={() => ask({ title: "Remove this endpoint?", text: `${h.url} will receive no more events.`, confirm: "Remove", go: () => api.removeEndpoint(h.id) })}>Remove</button>
              </div>
            </td>
          </tr>
        ))}
      </Grid>
      <p className={`mt-3 text-[13px] ${muted}`}>Each delivery is a JSON POST signed with <span className={mono}>X-Eternity-Signature: v1=HMAC-SHA256(timestamp + &quot;.&quot; + body)</span>, timestamp in <span className={mono}>X-Eternity-Timestamp</span>. Failed deliveries are retried with a growing delay.</p>
    </section>
  );
}
