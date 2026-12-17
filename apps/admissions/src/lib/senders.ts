import "server-only";
import { AwsClient } from "aws4fetch";

// Sending one message through the institution's own provider (1049). Ported from CampusTwin's notification sender
// (src/core/notifications/providers.ts: SES, MSG91, Twilio, WhatsApp Cloud API) plus SMTP, Resend, SendGrid, Gupshup, Kaleyra,
// Interakt and AiSensy. Keys come decrypted from the database for this one call and never reach a browser.
//   email:    smtp {host, port, username, from_email, from_name; password}   ses {region, from_email, from_name; access_key_id, secret_access_key}
//             resend {from_email, from_name; api_key}                        sendgrid {from_email, from_name; api_key}
//   sms:      msg91 {sender_id, pe_id, route; authkey}   twilio {account_sid, from; auth_token}
//             gupshup {userid, sender_id, pe_id; password}   kaleyra {sid, sender_id, pe_id; api_key}
//   whatsapp: meta_wa {phone_number_id, waba_id, language; token, app_secret}   gupshup_wa {source_number, app_name, language; api_key}
//             interakt {language; api_key}   aisensy {user_name_field; api_key}   twilio_wa {account_sid, from; auth_token}
// The template reference is the DLT template id (SMS) or the approved WhatsApp template name / id; the text goes as its one variable.
// THE DEMO NEVER SENDS: its build sets NEXT_PUBLIC_ETERNITY_SANDBOX=1 and the database says so too (both checked here).

export type Message = {
  channel: "email" | "sms" | "whatsapp"; provider: string; to: string; subject: string | null; body: string; templateRef: string | null;
  config: Record<string, unknown> | null; secret: string | null;
};
/** retry: the same message may pass on a later try (time-out, rate limit, the provider's own trouble). */
export type SendResult = { ok: true; ref: string } | { ok: false; error: string; retry: boolean };

export const isDemoBuild = () => process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";

const T = 10000;
const s = (v: unknown) => (v == null ? "" : String(v));
function keys(secret: string | null): Record<string, string> {
  if (!secret) return {};
  try { const o = JSON.parse(secret); return o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) : {}; } catch { return {}; }
}
async function answer(res: Response): Promise<{ text: string; json: Record<string, unknown> | null }> {
  const text = await res.text().catch(() => "");
  try { return { text, json: JSON.parse(text) as Record<string, unknown> }; } catch { return { text, json: null }; }
}
const transient = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;
const fail = (error: string, status = 400): SendResult => ({ ok: false, error: error.slice(0, 280), retry: transient(status) });

/** Indian 10-digit numbers get 91; anything else must already carry its country code. */
export function intlNumber(raw: string | null): string | null {
  const d = (raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}
const fromHeader = (c: Record<string, unknown>) => (c.from_name ? `${s(c.from_name).replace(/["<>]/g, "")} <${s(c.from_email)}>` : s(c.from_email));
const oneLine = (t: string) => t.replace(/\s*\n\s*/g, " ").replace(/ {4,}/g, "   ").slice(0, 1000);

// ---------- email
async function ses(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(s(c.region)) || !c.from_email) return fail("SES is not set up: region and from address are needed.");
  if (!k.access_key_id || !k.secret_access_key) return fail("SES keys are missing.");
  const aws = new AwsClient({ accessKeyId: k.access_key_id, secretAccessKey: k.secret_access_key, service: "ses", region: s(c.region) });
  const res = await aws.fetch(`https://email.${s(c.region)}.amazonaws.com/v2/email/outbound-emails`, {
    method: "POST", signal: AbortSignal.timeout(T), headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ FromEmailAddress: fromHeader(c), Destination: { ToAddresses: [m.to] },
      Content: { Simple: { Subject: { Data: m.subject ?? "", Charset: "UTF-8" }, Body: { Text: { Data: m.body, Charset: "UTF-8" } } } } }),
  });
  const { json } = await answer(res);
  if (res.ok) return { ok: true, ref: s(json?.MessageId || "ses").slice(0, 100) };
  return fail(`SES ${res.status}${json?.message ? ": " + s(json.message).slice(0, 150) : ""}`, res.status);
}
async function resend(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  if (!k.api_key || !c.from_email) return fail("Resend is not set up: API key and from address are needed.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { Authorization: `Bearer ${k.api_key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: fromHeader(c), to: [m.to], subject: m.subject ?? "", text: m.body }),
  });
  const { json } = await answer(res);
  if (res.ok && json?.id) return { ok: true, ref: s(json.id).slice(0, 100) };
  return fail(`Resend ${res.status}${json?.message ? ": " + s(json.message).slice(0, 150) : ""}`, res.status);
}
async function sendgrid(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  if (!k.api_key || !c.from_email) return fail("SendGrid is not set up: API key and from address are needed.");
  const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { Authorization: `Bearer ${k.api_key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ personalizations: [{ to: [{ email: m.to }] }], from: { email: s(c.from_email), ...(c.from_name ? { name: s(c.from_name) } : {}) },
      subject: m.subject ?? "", content: [{ type: "text/plain", value: m.body }] }),
  });
  if (res.ok) { await res.body?.cancel().catch(() => {}); return { ok: true, ref: (res.headers.get("x-message-id") ?? "sendgrid").slice(0, 100) }; }
  const { json } = await answer(res);
  const e = (json?.errors as { message?: string }[] | undefined)?.[0]?.message;
  return fail(`SendGrid ${res.status}${e ? ": " + e.slice(0, 150) : ""}`, res.status);
}
// SMTP needs a raw TCP connection, which only the Worker entry can open (cf-worker.ts puts the client on globalThis).
type SmtpFn = (o: { host: string; port: number; username: string; password: string; from: string; fromHeader: string; to: string; subject: string; body: string }) => Promise<{ ok: boolean; ref?: string; error?: string; retry?: boolean }>;
async function smtp(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const fn = (globalThis as { __admSmtp?: SmtpFn }).__admSmtp;
  if (!fn) return fail("SMTP sending is not available here.", 503);
  if (!c.host || !c.port || !c.username || !k.password || !c.from_email) return fail("SMTP is not set up: server, port, user name, password and from address are needed.");
  const r = await fn({ host: s(c.host), port: Number(c.port), username: s(c.username), password: k.password, from: s(c.from_email), fromHeader: fromHeader(c),
    to: m.to, subject: m.subject ?? "", body: m.body });
  return r.ok ? { ok: true, ref: (r.ref ?? "smtp").slice(0, 100) } : { ok: false, error: (r.error ?? "SMTP refused it").slice(0, 280), retry: !!r.retry };
}

// ---------- SMS (India: every SMS carries its registered DLT template id)
async function msg91(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!k.authkey || !c.sender_id) return fail("MSG91 is not set up: the auth key and sender id are needed.");
  if (!m.templateRef) return fail("No DLT template id on this message's template (Messages, Templates).");
  const q = new URLSearchParams({ authkey: k.authkey, mobiles: to, message: m.body, sender: s(c.sender_id), route: s(c.route) || "4", country: "91",
    DLT_TE_ID: m.templateRef, response: "json", unicode: /[^\x00-\x7F]/.test(m.body) ? "1" : "0" });
  if (c.pe_id) q.set("PE_ID", s(c.pe_id));
  const res = await fetch(`https://api.msg91.com/api/sendhttp.php?${q.toString()}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(T) });
  const { text, json } = await answer(res);
  if (res.ok && json?.type === "success") return { ok: true, ref: s(json.message || "msg91").slice(0, 100) };
  return fail(`MSG91: ${s(json?.message ?? (text || res.status)).slice(0, 150)}`, res.status);
}
async function twilio(m: Message, c: Record<string, unknown>, k: Record<string, string>, wa: boolean): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!/^AC[0-9a-f]{32}$/.test(s(c.account_sid)) || !c.from || !k.auth_token) return fail("Twilio is not set up: account SID, sender and auth token are needed.");
  const form = new URLSearchParams({ To: wa ? `whatsapp:+${to}` : `+${to}` });
  if (/^MG[0-9a-f]{32}$/.test(s(c.from))) form.set("MessagingServiceSid", s(c.from)); else form.set("From", wa ? `whatsapp:${s(c.from)}` : s(c.from));
  if (wa && m.templateRef && /^HX[0-9a-f]{32}$/.test(m.templateRef)) {
    form.set("ContentSid", m.templateRef);
    form.set("ContentVariables", JSON.stringify({ 1: oneLine(m.body) }));
  } else form.set("Body", m.body);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${s(c.account_sid)}/Messages.json`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { Authorization: `Basic ${btoa(`${s(c.account_sid)}:${k.auth_token}`)}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
  });
  const { json } = await answer(res);
  if (res.ok && json?.sid) return { ok: true, ref: s(json.sid).slice(0, 100) };
  return fail(`Twilio ${res.status}${json?.message ? ": " + s(json.message).slice(0, 150) : ""}`, res.status);
}
// Gupshup Enterprise SMS: enterprise.smsgupshup.com/GatewayAPI/rest (method SendMessage), DLT principal entity id and template id.
async function gupshup(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!c.userid || !k.password) return fail("Gupshup is not set up: user id and password are needed.");
  if (!m.templateRef) return fail("No DLT template id on this message's template (Messages, Templates).");
  const q = new URLSearchParams({ method: "SendMessage", send_to: to, msg: m.body, msg_type: /[^\x00-\x7F]/.test(m.body) ? "Unicode_Text" : "TEXT",
    userid: s(c.userid), auth_scheme: "plain", password: k.password, v: "1.1", format: "json", dltTemplateId: m.templateRef });
  if (c.sender_id) q.set("mask", s(c.sender_id));
  if (c.pe_id) q.set("principalEntityId", s(c.pe_id));
  const res = await fetch(`https://enterprise.smsgupshup.com/GatewayAPI/rest?${q.toString()}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(T) });
  const { text, json } = await answer(res);
  const r = json?.response as { status?: string; id?: string; details?: string } | undefined;
  if (res.ok && r?.status === "success") return { ok: true, ref: s(r.id || "gupshup").slice(0, 100) };
  return fail(`Gupshup: ${s(r?.details ?? (text || res.status)).slice(0, 150)}`, res.status);
}
// Kaleyra (api.kaleyra.io v1): POST /v1/<sid>/messages with the api-key header; type TXN; DLT template id and entity id.
async function kaleyra(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!/^[A-Za-z0-9]{6,64}$/.test(s(c.sid)) || !k.api_key || !c.sender_id) return fail("Kaleyra is not set up: SID, sender id and API key are needed.");
  if (!m.templateRef) return fail("No DLT template id on this message's template (Messages, Templates).");
  const form = new URLSearchParams({ to: `+${to}`, sender: s(c.sender_id), body: m.body, type: "TXN", template_id: m.templateRef });
  if (c.pe_id) form.set("entity_id", s(c.pe_id));
  const res = await fetch(`https://api.kaleyra.io/v1/${s(c.sid)}/messages`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { "api-key": k.api_key, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
  });
  const { json } = await answer(res);
  const id = s(json?.id || (json?.data as { message_id?: string }[] | undefined)?.[0]?.message_id);
  if (res.ok && id) return { ok: true, ref: id.slice(0, 100) };
  const e = (json?.error as { message?: string } | undefined)?.message ?? s(json?.message);
  return fail(`Kaleyra ${res.status}${e ? ": " + e.slice(0, 150) : ""}`, res.status);
}

// ---------- WhatsApp Business (outside 24 hours of the person's last message only approved templates are delivered)
async function metaWa(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!/^\d{5,25}$/.test(s(c.phone_number_id)) || !k.token) return fail("WhatsApp is not set up: the phone number id and access token are needed.");
  const payload = m.templateRef
    ? { messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
        template: { name: m.templateRef, language: { code: s(c.language) || "en" }, components: [{ type: "body", parameters: [{ type: "text", text: oneLine(m.body) }] }] } }
    : { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: m.body.slice(0, 4096) } };
  const res = await fetch(`https://graph.facebook.com/v21.0/${s(c.phone_number_id)}/messages`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { Authorization: `Bearer ${k.token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const { json } = await answer(res);
  const id = (json?.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (res.ok && id) return { ok: true, ref: id.slice(0, 100) };
  const err = json?.error as { message?: string } | undefined;
  return fail(`WhatsApp ${res.status}${err?.message ? ": " + err.message.slice(0, 150) : ""}`, res.status);
}
// Gupshup WhatsApp: api.gupshup.io/wa/api/v1/template/msg (template id + params) or /msg (a text, only inside 24 hours).
async function gupshupWa(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  const src = s(c.source_number).replace(/\D/g, "");
  if (!src || !c.app_name || !k.api_key) return fail("Gupshup WhatsApp is not set up: source number, app name and API key are needed.");
  const form = new URLSearchParams({ channel: "whatsapp", source: src, destination: to, "src.name": s(c.app_name) });
  if (m.templateRef) form.set("template", JSON.stringify({ id: m.templateRef, params: [oneLine(m.body)] }));
  else form.set("message", JSON.stringify({ type: "text", text: m.body.slice(0, 4096) }));
  const res = await fetch(`https://api.gupshup.io/wa/api/v1/${m.templateRef ? "template/msg" : "msg"}`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { apikey: k.api_key, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
  });
  const { json } = await answer(res);
  if (res.ok && json?.messageId) return { ok: true, ref: s(json.messageId).slice(0, 100) };
  return fail(`Gupshup WhatsApp ${res.status}${json?.message ? ": " + s(json.message).slice(0, 150) : ""}`, res.status);
}
// Interakt public API: POST api.interakt.ai/v1/public/message/ (Basic <api key>), approved templates only.
async function interakt(m: Message, c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!k.api_key) return fail("Interakt is not set up: the API key is needed.");
  if (!m.templateRef) return fail("Interakt sends approved templates only: set the template name on this template (Messages, Templates).");
  const res = await fetch("https://api.interakt.ai/v1/public/message/", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
    headers: { Authorization: `Basic ${k.api_key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ countryCode: `+${to.slice(0, to.length - 10)}`, phoneNumber: to.slice(-10), type: "Template",
      template: { name: m.templateRef, languageCode: s(c.language) || "en", bodyValues: [oneLine(m.body)] } }),
  });
  const { json } = await answer(res);
  if (res.ok && json?.result) return { ok: true, ref: s(json.id || "interakt").slice(0, 100) };
  return fail(`Interakt ${res.status}${json?.message ? ": " + s(json.message).slice(0, 150) : ""}`, res.status);
}
// AiSensy campaign API: POST backend.aisensy.com/campaign/t1/api/v2 (an API campaign per template; the campaign name is the reference).
async function aisensy(m: Message, _c: Record<string, unknown>, k: Record<string, string>): Promise<SendResult> {
  const to = intlNumber(m.to);
  if (!to) return fail("No valid phone number.");
  if (!k.api_key) return fail("AiSensy is not set up: the API key is needed.");
  if (!m.templateRef) return fail("AiSensy sends through API campaigns: set the campaign name as this template's WhatsApp name.");
  const res = await fetch("https://backend.aisensy.com/campaign/t1/api/v2", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(T), headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey: k.api_key, campaignName: m.templateRef, destination: `+${to}`, userName: "Applicant", templateParams: [oneLine(m.body)] }),
  });
  const { json, text } = await answer(res);
  if (res.ok && (json?.success === true || json?.success === "true")) return { ok: true, ref: s(json.submitted_message_id || json.messageId || "aisensy").slice(0, 100) };
  return fail(`AiSensy ${res.status}: ${s(json?.message ?? text).slice(0, 150)}`, res.status);
}

export async function sendMessage(m: Message, opts?: { demoDb?: boolean }): Promise<SendResult> {
  if (isDemoBuild() || opts?.demoDb) return { ok: false, error: "Demo: messages are never sent.", retry: false };
  const c = (m.config ?? {}) as Record<string, unknown>, k = keys(m.secret);
  if (!m.to) return fail("No address.");
  try {
    switch (m.provider) {
      case "smtp": return await smtp(m, c, k);
      case "ses": return await ses(m, c, k);
      case "resend": return await resend(m, c, k);
      case "sendgrid": return await sendgrid(m, c, k);
      case "msg91": return await msg91(m, c, k);
      case "twilio": return await twilio(m, c, k, false);
      case "gupshup": return await gupshup(m, c, k);
      case "kaleyra": return await kaleyra(m, c, k);
      case "meta_wa": return await metaWa(m, c, k);
      case "gupshup_wa": return await gupshupWa(m, c, k);
      case "interakt": return await interakt(m, c, k);
      case "aisensy": return await aisensy(m, c, k);
      case "twilio_wa": return await twilio(m, c, k, true);
      default: return fail(`Unknown provider ${m.provider}`);
    }
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return name === "TimeoutError" ? fail("The provider did not answer in 10 seconds.", 0) : fail("Sending failed: the provider could not be reached.", 0);
  }
}
