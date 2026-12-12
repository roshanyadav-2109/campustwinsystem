// Sending one message through an institution's provider. Shared by every
// edition. Providers:
//   ses   Amazon SES (email). config: { region, from }; secret: { accessKeyId, secretAccessKey }
//   http  any SMS / WhatsApp gateway. config: { url, method?, headers?, body, content_type?: "json" | "form" };
//         the address, headers and body may use {to}, {text}, {subject},
//         {template_id} and any key of the secret JSON (e.g. {api_key}), so a
//         provider is set up by the institution without code.
//   msg91    MSG91 SMS with DLT. config: { sender, route?, pe_id? }; secret: { authkey }
//   twilio   Twilio SMS / WhatsApp. config: { account_sid, from }; secret: { auth_token }
//   meta_wa  WhatsApp Cloud API. config: { phone_number_id, language?, graph_version? }; secret: { token }
// Keys come from Vault through the dispatcher; they never reach a browser.
import { AwsClient } from "aws4fetch";

export type Delivery = {
  id: number; channel: "sms" | "whatsapp" | "email"; provider: string;
  to_address: string | null; subject: string | null; body: string; external_id: string | null;
  config: Record<string, unknown> | null; secret: string | null;
};
export type SendResult = { ok: true; ref: string } | { ok: false; error: string };

const PLACEHOLDER = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
const jsonEscape = (s: string) => JSON.stringify(s).slice(1, -1);

function fill(template: string, vars: Record<string, string>, mode: "plain" | "json" | "url"): string {
  return template.replace(PLACEHOLDER, (_, k: string) => {
    const v = vars[k] ?? "";
    return mode === "json" ? jsonEscape(v) : mode === "url" ? encodeURIComponent(v) : v;
  });
}

function parseSecret(secret: string | null): Record<string, string> {
  if (!secret) return {};
  try {
    const o = JSON.parse(secret);
    return o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) : {};
  } catch { return {}; }
}

async function sendSes(d: Delivery): Promise<SendResult> {
  const cfg = (d.config ?? {}) as { region?: string; from?: string };
  const key = parseSecret(d.secret);
  if (!cfg.region || !/^[a-z]{2}-[a-z]+-\d$/.test(cfg.region) || !cfg.from) return { ok: false, error: "Email is not set up: region and from address are needed." };
  if (!key.accessKeyId || !key.secretAccessKey) return { ok: false, error: "Email keys are missing." };
  if (!d.to_address) return { ok: false, error: "No email address." };
  const aws = new AwsClient({ accessKeyId: key.accessKeyId, secretAccessKey: key.secretAccessKey, service: "ses", region: cfg.region });
  const res = await aws.fetch(`https://email.${cfg.region}.amazonaws.com/v2/email/outbound-emails`, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      FromEmailAddress: cfg.from,
      Destination: { ToAddresses: [d.to_address] },
      Content: { Simple: { Subject: { Data: d.subject ?? "", Charset: "UTF-8" }, Body: { Text: { Data: d.body, Charset: "UTF-8" } } } },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    let m = "";
    try { m = String(JSON.parse(text).message ?? ""); } catch { /* not JSON */ }
    return { ok: false, error: `SES ${res.status}${m ? ": " + m.slice(0, 150) : ""}` };
  }
  try { return { ok: true, ref: String(JSON.parse(text).MessageId ?? "ses").slice(0, 80) }; } catch { return { ok: true, ref: "ses" }; }
}

// The institution types the gateway address, and the request runs on our
// servers, so it must never reach our own services or a private network.
const BLOCKED_HOST = /(^|\.)(localhost|campustwin\.org|workers\.dev|supabase\.co|supabase\.in|cloudflarestorage\.com|internal|local)$/i;
export function safeGatewayUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const h = u.hostname.replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(h) || h.includes(":") || !h.includes(".") || BLOCKED_HOST.test(h)) return null;
  return u;
}

async function sendHttp(d: Delivery): Promise<SendResult> {
  const cfg = (d.config ?? {}) as { url?: string; method?: string; headers?: Record<string, string>; body?: string; content_type?: string };
  if (!d.to_address) return { ok: false, error: "No phone number." };
  const vars: Record<string, string> = { ...parseSecret(d.secret), to: d.to_address, text: d.body, subject: d.subject ?? "", template_id: d.external_id ?? "" };
  const url = safeGatewayUrl(fill(cfg.url ?? "", vars, "url"));
  if (!url) return { ok: false, error: "The gateway address is not allowed. Use the provider's public https address." };
  const method = (cfg.method || "POST").toUpperCase() === "GET" ? "GET" : "POST";
  const form = cfg.content_type === "form";
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(cfg.headers ?? {})) headers[k] = fill(String(v), vars, "plain");
  let body: string | undefined;
  if (method === "POST") {
    headers["Content-Type"] = form ? "application/x-www-form-urlencoded" : "application/json";
    body = form
      ? fill(cfg.body || "to={to}&text={text}", vars, "url")
      : cfg.body ? fill(cfg.body, vars, "json") : JSON.stringify({ to: d.to_address, text: d.body, template_id: d.external_id });
  }
  const res = await fetch(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(10000) });
  await res.body?.cancel().catch(() => {});
  if (res.status >= 300 && res.status < 400) return { ok: false, error: `Gateway redirected (${res.status}); use its final address.` };
  return res.ok ? { ok: true, ref: `HTTP ${res.status}` } : { ok: false, error: `Gateway answered ${res.status}.` };
}

// ---------- ready-made providers ----------
// A phone number as digits with the country code (Indian 10-digit numbers get 91).
export function intlNumber(raw: string | null): string | null {
  const d = (raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}
async function answer(res: Response): Promise<{ text: string; json: Record<string, unknown> | null }> {
  const text = await res.text().catch(() => "");
  try { return { text, json: JSON.parse(text) as Record<string, unknown> }; } catch { return { text, json: null }; }
}

// MSG91 SMS (India, DLT): api.msg91.com/api/sendhttp.php with the DLT template id (DLT_TE_ID) and entity id (PE_ID).
//   config: { sender, route?, pe_id? }   secret: { authkey }   template id: the message's registered DLT template id
// Spec: msg91.com/help/MSG91/check-your-sms-api-and-dlt-parameters and api.msg91.com/apidoc/textsms/send-sms-v1.php.
async function sendMsg91(d: Delivery): Promise<SendResult> {
  const cfg = (d.config ?? {}) as { sender?: string; route?: string; pe_id?: string };
  const key = parseSecret(d.secret);
  const to = intlNumber(d.to_address);
  if (!to) return { ok: false, error: "No valid phone number." };
  if (!key.authkey || !cfg.sender) return { ok: false, error: "MSG91 is not set up: the auth key and sender id are needed." };
  if (!d.external_id) return { ok: false, error: "No DLT template id for this message (Settings, Messages, wording)." };
  const q = new URLSearchParams({ authkey: key.authkey, mobiles: to, message: d.body, sender: cfg.sender, route: cfg.route || "4", country: "91",
    DLT_TE_ID: d.external_id, response: "json", unicode: /[^\x00-\x7F]/.test(d.body) ? "1" : "0" });
  if (cfg.pe_id) q.set("PE_ID", cfg.pe_id);
  const res = await fetch(`https://api.msg91.com/api/sendhttp.php?${q.toString()}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10000) });
  const { text, json } = await answer(res);
  if (res.ok && json?.type === "success") return { ok: true, ref: String(json.message ?? "msg91").slice(0, 80) };
  return { ok: false, error: `MSG91: ${String(json?.message ?? (text || res.status)).slice(0, 150)}` };
}

// Twilio Programmable Messaging (SMS and WhatsApp): POST /2010-04-01/Accounts/{sid}/Messages.json, Basic auth.
//   config: { account_sid, from }  (from: +E.164 number, or a Messaging Service id MG...)   secret: { auth_token }
//   WhatsApp: the message's template id is a Content template (HX...), sent with the text as variable {{1}};
//   without one the text goes as it is (WhatsApp delivers that only within 24 hours of the person's last message).
// Spec: twilio.com/docs/messaging/api/message-resource (Create a Message).
async function sendTwilio(d: Delivery): Promise<SendResult> {
  const cfg = (d.config ?? {}) as { account_sid?: string; from?: string };
  const key = parseSecret(d.secret);
  const to = intlNumber(d.to_address);
  if (!to) return { ok: false, error: "No valid phone number." };
  if (!cfg.account_sid || !/^AC[0-9a-f]{32}$/.test(cfg.account_sid) || !cfg.from || !key.auth_token) return { ok: false, error: "Twilio is not set up: account SID, sender and auth token are needed." };
  const wa = d.channel === "whatsapp";
  const form = new URLSearchParams({ To: wa ? `whatsapp:+${to}` : `+${to}` });
  if (/^MG[0-9a-f]{32}$/.test(cfg.from)) form.set("MessagingServiceSid", cfg.from);
  else form.set("From", wa ? `whatsapp:${cfg.from}` : cfg.from);
  if (wa && d.external_id && /^HX[0-9a-f]{32}$/.test(d.external_id)) {
    form.set("ContentSid", d.external_id);
    form.set("ContentVariables", JSON.stringify({ 1: d.body.replace(/\s*\n\s*/g, " ").slice(0, 1000) }));
  } else form.set("Body", d.body);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.account_sid}/Messages.json`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Basic ${btoa(`${cfg.account_sid}:${key.auth_token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const { json } = await answer(res);
  if (res.ok && json?.sid) return { ok: true, ref: String(json.sid).slice(0, 80) };
  return { ok: false, error: `Twilio ${res.status}${json?.message ? ": " + String(json.message).slice(0, 150) : ""}` };
}

// WhatsApp Cloud API (Meta): POST graph.facebook.com/{version}/{phone_number_id}/messages, Bearer token.
//   config: { phone_number_id, language?, graph_version? }   secret: { token }
//   The message's template id is the approved template's name; its body has one variable {{1}} that carries the
//   text. Without a template the text is sent as a plain message (only within 24 hours of the person's last message).
// Spec: developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages and
//       .../whatsapp/templates/components (body parameters).
async function sendMetaWa(d: Delivery): Promise<SendResult> {
  const cfg = (d.config ?? {}) as { phone_number_id?: string; language?: string; graph_version?: string };
  const key = parseSecret(d.secret);
  const to = intlNumber(d.to_address);
  if (!to) return { ok: false, error: "No valid phone number." };
  if (!cfg.phone_number_id || !/^\d{5,25}$/.test(cfg.phone_number_id) || !key.token) return { ok: false, error: "WhatsApp is not set up: the phone number id and access token are needed." };
  const version = /^v\d{1,2}\.0$/.test(cfg.graph_version ?? "") ? cfg.graph_version : "v27.0";
  // template variables may not hold new lines or long runs of spaces
  const text = d.body.replace(/\s*\n\s*/g, " ").replace(/ {4,}/g, "   ").slice(0, 1000);
  const payload = d.external_id
    ? { messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
        template: { name: d.external_id, language: { code: cfg.language || "en" }, components: [{ type: "body", parameters: [{ type: "text", text }] }] } }
    : { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: d.body.slice(0, 4096) } };
  const res = await fetch(`https://graph.facebook.com/${version}/${cfg.phone_number_id}/messages`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${key.token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const { json } = await answer(res);
  const id = (json?.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (res.ok && id) return { ok: true, ref: id.slice(0, 80) };
  const err = json?.error as { message?: string } | undefined;
  return { ok: false, error: `WhatsApp ${res.status}${err?.message ? ": " + err.message.slice(0, 150) : ""}` };
}

export async function sendDelivery(d: Delivery): Promise<SendResult> {
  // The demo environment never sends a real message (its build sets this flag; live never does).
  if (process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1") return { ok: false, error: "Demo environment: messages are not sent." };
  try {
    if (d.provider === "ses") return await sendSes(d);
    if (d.provider === "http") return await sendHttp(d);
    if (d.provider === "msg91" && d.channel === "sms") return await sendMsg91(d);
    if (d.provider === "twilio" && d.channel !== "email") return await sendTwilio(d);
    if (d.provider === "meta_wa" && d.channel === "whatsapp") return await sendMetaWa(d);
    return { ok: false, error: `Unknown provider ${d.provider}` };
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return { ok: false, error: name === "TimeoutError" ? "The provider did not answer in 10 seconds." : "Sending failed." };
  }
}
