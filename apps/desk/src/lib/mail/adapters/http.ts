import { classify, type ProviderCreds, type SendInput, type SendResult } from "../sender";

// Any HTTPS relay: POSTs the message as JSON with a bearer token. config.url must be https.
export async function sendHttp(p: ProviderCreds, m: SendInput): Promise<SendResult> {
  const url = p.config.url;
  if (!url || !/^https:\/\//i.test(url)) return { ok: false, retry: false, error: "Relay address must start with https://" };
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(p.secrets.token ? { authorization: `Bearer ${p.secrets.token}` } : {}) },
    body: JSON.stringify({ from: m.from, to: m.to, reply_to: m.replyTo, subject: m.subject, html: m.html, text: m.text, headers: m.headers, attachments: m.attachments }),
  });
  const body = await res.text();
  return res.ok ? { ok: true, providerId: null } : classify(res.status, body);
}
