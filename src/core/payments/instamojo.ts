import "server-only";
import { gwFetch } from "./relay";
import { GATEWAY_FIELDS } from "./choices";
import type { HostedGateway, Keys, Verified } from "./hosted";
import type { GatewayOrder } from "./gateways";
import { instamojoPayment, instamojoPurpose, instamojoRequest, together } from "./answers";

// Instamojo (API v2), on the institution's own account.
//   config: { client_id }   secret: { client_secret }
// Spec (checked 27 Dec 2026): docs.instamojo.com/reference (access token, create and get a payment request, get payment details,
// sandbox at test.instamojo.com). One payment request is made per order and kept as the order's reference; the result is read
// from Instamojo's API with the institution's keys, never from what comes back with the payer.
const base = (mode: string) => (mode === "test" ? "https://test.instamojo.com" : "https://api.instamojo.com");

async function send(url: string, init: { method: string; token?: string; form?: Record<string, string> }): Promise<{ http: number; json: unknown }> {
  try {
    const r = await gwFetch(url, {
      method: init.method,
      headers: { Accept: "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: init.form ? new URLSearchParams(init.form).toString() : undefined,
      signal: AbortSignal.timeout(15000),
    });
    return { http: r.status, json: await r.json().catch(() => null) };
  } catch { return { http: 0, json: null }; }
}
async function signIn(mode: string, keys: Keys): Promise<{ http: number; token: string | null }> {
  const r = await send(`${base(mode)}/oauth2/token/`, { method: "POST", form: { grant_type: "client_credentials", client_id: keys.config.client_id, client_secret: keys.secret.client_secret } });
  const t = (r.json as { access_token?: unknown } | null)?.access_token;
  return { http: r.http, token: r.http === 200 && typeof t === "string" && t ? t : null };
}
async function readRequest(order: GatewayOrder, token: string, id: string) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(id)) return null;
  const r = await send(`${base(order.mode)}/v2/payment_requests/${id}/`, { method: "GET", token });
  return r.http === 200 ? instamojoRequest(r.json, { base: base(order.mode), id, publicId: order.public_id, amount: Number(order.amount) }) : null;
}

/** The return address as a path: Instamojo adds its own query to it. */
function pathBack(callbackUrl: string): string {
  const u = new URL(callbackUrl);
  const o = u.searchParams.get("o"), s = u.searchParams.get("s"), r = u.searchParams.get("r");
  if (!o || !s) return callbackUrl;   // already a plain path (Admissions)
  return `${u.origin}/api/payments/back/instamojo/${o}/${s}${r?.startsWith("/") ? r : "/dashboard/fees"}`;
}
const page = (s: string) => { try { const u = new URL(s); return u.protocol === "https:" && (u.hostname === "instamojo.com" || u.hostname.endsWith(".instamojo.com")) ? u.href : null; } catch { return null; } };
const NOT_STARTED = "The payment could not be started. Please try again shortly, or pay at the office.";

export const instamojo: HostedGateway = {
  id: "instamojo",
  label: "Instamojo",
  fields: GATEWAY_FIELDS.instamojo,
  oneRef: true,
  async start(order, keys, ctx) {
    const amount = Number(order.amount);
    if (amount < 9 || amount > 200000) return { ok: false, error: "Instamojo takes Rs 9 to Rs 2,00,000 at a time. Please pay this at the office." };
    const { token } = await signIn(order.mode, keys);
    if (!token) return { ok: false, error: NOT_STARTED };
    if (order.provider_order_id) {
      // the same request again (a second click, another tab): never a second one for one order
      const p = await readRequest(order, token, order.provider_order_id);
      if (p?.status === "Completed") return { ok: false, error: "This payment is already complete." };
      const url = p ? page(p.longurl) : null;
      return url ? { ok: true, step: { kind: "redirect", url }, providerOrderId: order.provider_order_id } : { ok: false, error: NOT_STARTED };
    }
    const digits = (order.payer_phone ?? "").replace(/\D/g, "").slice(-10);
    const r = await send(`${base(order.mode)}/v2/payment_requests/`, { method: "POST", token, form: {
      amount: amount.toFixed(2), purpose: instamojoPurpose(order.public_id), buyer_name: (order.payer_name ?? order.student_name).slice(0, 100),
      ...(order.payer_email ? { email: order.payer_email.slice(0, 75) } : {}), ...(digits.length === 10 ? { phone: digits } : {}),
      redirect_url: pathBack(ctx.callbackUrl), webhook: ctx.callbackUrl.includes("/api/payments/return/") ? `${ctx.origin}/api/payments/webhook/instamojo` : ctx.callbackUrl,
      allow_repeated_payments: "False", send_email: "False", send_sms: "False",
    } });
    const j = r.json as { id?: unknown; longurl?: unknown } | null;
    const url = page(String(j?.longurl ?? ""));
    if (!(r.http === 200 || r.http === 201) || typeof j?.id !== "string" || !/^[A-Za-z0-9]{8,64}$/.test(j.id) || !url) return { ok: false, error: NOT_STARTED };
    return { ok: true, step: { kind: "redirect", url }, providerOrderId: j.id };
  },
  async verify(order, keys): Promise<Verified> {
    const id = order.provider_order_id;
    const { token } = id ? await signIn(order.mode, keys) : { token: null };
    if (!id || !token) return { status: "unknown" };
    const p = await readRequest(order, token, id);
    if (!p) return { status: "unknown" };
    // a clear answer that no payment was made (recorded as failed only when the order's time is over)
    if (!p.payments.length) return p.status === "Completed" ? { status: "unknown" } : { status: "failed", reason: "The payment was not completed" };
    if (p.payments.length > 10) return { status: "unknown" };
    const all = await Promise.all(p.payments.map(async (u) => {
      const r = await send(u, { method: "GET", token });
      return r.http === 200 ? instamojoPayment(r.json, { requestId: id, amount: Number(order.amount) }) : ({ status: "unknown" } as const);
    }));
    return together(all);
  },
  // notices are a form with "purpose", which carries our order number: only a signal to ask Instamojo again
  noticeOrderId(raw) {
    return /^Fees ([a-f0-9]{24})$/.exec(new URLSearchParams(raw).get("purpose") ?? "")?.[1] ?? null;
  },
  async test(keys, mode) {
    const r = await signIn(mode, keys);
    if (r.token) return { ok: true };
    return { ok: false, error: r.http === 400 || r.http === 401 ? "Instamojo did not accept these keys. Check the client ID, the client secret and test or live mode." : "Instamojo could not be reached. Try again shortly." };
  },
};
