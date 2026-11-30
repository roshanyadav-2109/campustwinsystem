import "server-only";
import { serviceClient } from "@/lib/service";
import { adapterFor, type Creds, type Outcome, type PayItem } from "./index.ts";

// Server side of salary payments. The caller has ALREADY been authorised through the signed-in person's own session (hr.payout_can / hr.payout_status).
// Keys and decrypted bank details come only through the service-only database functions, and only for the length of one call.

type Row = Record<string, unknown>;
const hr = () => serviceClient("hr");

export async function loadCreds(org: string): Promise<Creds | null> {
  const { data } = await hr().rpc("payout_svc_creds", { p_org: org });
  const d = data as { provider?: string; mode?: string; config?: Record<string, string>; secrets?: Record<string, string> } | null;
  if (!d?.provider || !adapterFor(d.provider)) return null;
  return { provider: d.provider as Creds["provider"], mode: d.mode === "live" ? "live" : "test", config: d.config ?? {}, secrets: d.secrets ?? {} };
}

export async function record(o: Outcome): Promise<boolean> {
  if (o.status === "queued") return false;   // no definite answer: nothing is recorded, it is sent again under the same reference
  const { data } = await hr().rpc("payout_svc_record", { p_id: o.id, p_status: o.status, p_ref: o.providerRef ?? null, p_utr: o.utr ?? null, p_reason: o.reason ?? null });
  return !!(data as Row | null)?.found;
}

// Sends the next small batch (sized so one call stays inside the platform's limit on outgoing requests).
export async function sendBatch(run: number): Promise<{ sent: number; remaining: number; error?: string }> {
  const { data: r } = await hr().from("payroll_run").select("org_id").eq("id", run).maybeSingle();
  const org = (r as { org_id?: string } | null)?.org_id;
  if (!org) return { sent: 0, remaining: 0, error: "Run not found." };
  const c = await loadCreds(org);
  const a = c && adapterFor(c.provider);
  if (!c || !a) return { sent: 0, remaining: 0, error: "No payout account is connected." };
  const limit = Math.max(1, Math.floor(36 / a.cost));
  const { data: next } = await hr().rpc("payout_svc_next", { p_run: run, p_limit: limit });
  const rows = (Array.isArray(next) ? next : []) as (PayItem & { provider: string; provider_mode: string })[];
  const items: PayItem[] = [];
  const out: Outcome[] = [];
  for (const x of rows) {
    // created under another provider or mode than the one connected now: do not send it somewhere else
    if (x.provider !== c.provider || x.provider_mode !== c.mode) out.push({ id: x.id, status: "failed", reason: "The payout account was changed after this payment was queued. Retry it." });
    else items.push({ id: x.id, ref: x.ref, name: x.name, account: x.account, ifsc: x.ifsc, amount: Number(x.amount), mode: x.mode, code: x.code, month: x.month });
  }
  if (items.length) out.push(...(await a.send(c, items, fetch)));
  let sent = 0;
  for (const o of out) if (await record(o)) sent++;
  const { count } = await hr().from("payout").select("id", { count: "exact", head: true }).eq("run_id", run).eq("status", "queued");
  return { sent, remaining: count ?? 0 };
}

// "Refresh status": asks the provider about payments still processing.
export async function refreshRun(run: number): Promise<{ checked: number; changed: number }> {
  const { data: r } = await hr().from("payroll_run").select("org_id").eq("id", run).maybeSingle();
  const org = (r as { org_id?: string } | null)?.org_id;
  const c = org ? await loadCreds(org) : null;
  const a = c && adapterFor(c.provider);
  if (!c || !a) return { checked: 0, changed: 0 };
  const { data } = await hr().rpc("payout_svc_open", { p_run: run, p_limit: Math.max(1, Math.floor(36 / a.cost)) });
  const rows = (Array.isArray(data) ? data : []) as { id: number; ref: string; provider_ref: string | null }[];
  let changed = 0;
  for (const x of rows) {
    const o = await a.status(c, { id: x.id, ref: x.ref, providerRef: x.provider_ref }, fetch);
    if (o && o.status !== "processing" && (await record(o))) changed++;
  }
  return { checked: rows.length, changed };
}

export async function testConnection(org: string): Promise<{ ok: boolean; message: string }> {
  const c = await loadCreds(org);
  const a = c && adapterFor(c.provider);
  if (!c || !a) return { ok: false, message: "Save the keys first." };
  const miss = a.fields.filter((f) => (f.secret ? !c.secrets[f.key] : !c.config[f.key] && !/optional/i.test(f.label)));
  if (miss.length) return { ok: false, message: `Missing: ${miss.map((m) => m.label).join(", ")}.` };
  return a.test(c, fetch);
}

// A webhook. The organisation is taken from OUR payout row (found by the reference we made or the provider's id), never from the message.
// Signed providers: the signature is checked with that organisation's own secret before anything is recorded. Providers that document no
// signature: the message only tells us which payment to look at; the status is then asked from the provider directly.
export async function handleWebhook(provider: string, raw: string, header: (n: string) => string | null): Promise<number> {
  const a = adapterFor(provider);
  if (!a) return 404;
  const events = a.parse(raw);
  const cache = new Map<string, Creds | null>();
  for (const ev of events.slice(0, 20)) {
    if (!ev.ref && !ev.providerRef) continue;
    const { data: f } = await hr().rpc("payout_svc_find", { p_provider: provider, p_ref: ev.ref ?? null, p_provider_ref: ev.providerRef ?? null });
    const found = f as { id: number; org: string; ref: string; provider_ref: string | null } | null;
    if (!found) continue;
    if (!cache.has(found.org)) cache.set(found.org, await loadCreds(found.org));
    const c = cache.get(found.org);
    if (!c || c.provider !== a.id) continue;
    if (a.signed) {
      if (!(await a.verify(raw, header, c))) return 400;
      if (ev.status) await record({ id: found.id, status: ev.status, providerRef: ev.providerRef, utr: ev.utr, reason: ev.reason });
    } else {
      const o = await a.status(c, { id: found.id, ref: found.ref, providerRef: found.provider_ref ?? ev.providerRef }, fetch);
      if (o) await record(o);
    }
  }
  return 200;
}
