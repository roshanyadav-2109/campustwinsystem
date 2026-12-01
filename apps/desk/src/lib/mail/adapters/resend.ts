import { classify, formatFrom, type ProviderCreds, type SendInput, type SendResult } from "../sender";

export async function sendResend(p: ProviderCreds, m: SendInput): Promise<SendResult> {
  const key = p.secrets.api_key;
  if (!key) return { ok: false, retry: false, error: "Resend API key missing" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: formatFrom(m.from), to: [m.to], subject: m.subject, html: m.html, text: m.text,
      reply_to: m.replyTo, headers: m.headers,
      attachments: m.attachments?.map((a) => ({ filename: a.filename, content: a.contentBase64 })),
    }),
  });
  const body = await res.text();
  if (!res.ok) return classify(res.status, body);
  let id: string | null = null;
  try { id = JSON.parse(body).id ?? null; } catch { /* ignore */ }
  return { ok: true, providerId: id };
}
