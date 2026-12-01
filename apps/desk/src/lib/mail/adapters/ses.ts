import { classify, formatFrom, type ProviderCreds, type SendInput, type SendResult } from "../sender";

// Amazon SES v2 SendEmail, signed with AWS Signature V4 using WebCrypto (no SDK).
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hmac(key: ArrayBuffer | string, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

export async function sendSes(p: ProviderCreds, m: SendInput, now = new Date()): Promise<SendResult> {
  const region = p.config.region;
  const ak = p.secrets.access_key_id, sk = p.secrets.secret_access_key;
  if (!region || !/^[a-z]{2}-[a-z]+-\d$/.test(region) || !ak || !sk) return { ok: false, retry: false, error: "SES region or keys missing" };
  const host = `email.${region}.amazonaws.com`;
  const body = JSON.stringify({
    FromEmailAddress: formatFrom(m.from),
    Destination: { ToAddresses: [m.to] },
    ReplyToAddresses: m.replyTo ? [m.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: m.subject, Charset: "UTF-8" },
        Body: { Html: { Data: m.html, Charset: "UTF-8" }, Text: { Data: m.text, Charset: "UTF-8" } },
        Headers: m.headers ? Object.entries(m.headers).map(([Name, Value]) => ({ Name, Value })) : undefined,
      },
    },
  });
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amz.slice(0, 8);
  const scope = `${date}/${region}/ses/aws4_request`;
  const payloadHash = await sha256(body);
  const canonical = ["POST", "/v2/email/outbound-emails", "", `content-type:application/json\nhost:${host}\nx-amz-date:${amz}\n`, "content-type;host;x-amz-date", payloadHash].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, await sha256(canonical)].join("\n");
  const kDate = await hmac("AWS4" + sk, date);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, "ses");
  const kSigning = await hmac(kService, "aws4_request");
  const signature = hex(await hmac(kSigning, toSign));
  const res = await fetch(`https://${host}/v2/email/outbound-emails`, {
    method: "POST",
    headers: {
      "content-type": "application/json", "x-amz-date": amz,
      authorization: `AWS4-HMAC-SHA256 Credential=${ak}/${scope}, SignedHeaders=content-type;host;x-amz-date, Signature=${signature}`,
    },
    body,
  });
  const text = await res.text();
  if (!res.ok) return classify(res.status, text);
  let id: string | null = null;
  try { id = JSON.parse(text).MessageId ?? null; } catch { /* ignore */ }
  return { ok: true, providerId: id };
}
