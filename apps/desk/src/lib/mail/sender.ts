// Pluggable outbound sender. Built OFF: nothing here runs unless an institution has switched a
// provider on in Settings, Email. Workers cannot open raw SMTP connections on the free plan, so
// "SMTP" means the institution's own provider reached over HTTPS (Resend, Amazon SES, or any HTTPS
// relay that accepts the JSON below).

import { sendResend } from "./adapters/resend";
import { sendSes } from "./adapters/ses";
import { sendHttp } from "./adapters/http";

export type Attachment = { filename: string; contentType: string; contentBase64: string };

export type SendInput = {
  from: { name: string; address: string };
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: Attachment[];
};

export type SendResult =
  | { ok: true; providerId: string | null }
  | { ok: false; retry: boolean; hard?: boolean; error: string }; // hard: the address itself is bad (bounce/complaint)

export type ProviderCreds = {
  kind: "resend" | "ses" | "http";
  config: Record<string, string>;   // not secret: region, endpoint url
  secrets: Record<string, string>;  // from Vault: api_key, access_key_id, secret_access_key, token
};

export async function send(p: ProviderCreds, m: SendInput): Promise<SendResult> {
  // The demo environment never sends a real email (its build sets this flag; live never does).
  if (process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1") return { ok: false, retry: false, error: "Demo environment: email is not sent." };
  try {
    switch (p.kind) {
      case "resend": return await sendResend(p, m);
      case "ses": return await sendSes(p, m);
      case "http": return await sendHttp(p, m);
      default: return { ok: false, retry: false, error: "Unknown provider" };
    }
  } catch (e) {
    return { ok: false, retry: true, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

export const formatFrom = (f: { name: string; address: string }) =>
  `${f.name.replace(/["\r\n<>]/g, "").trim() || f.address} <${f.address}>`;

// Common HTTP status handling: 4xx (except 408, 429) will not succeed on retry.
export function classify(status: number, body: string): SendResult {
  const error = `HTTP ${status}: ${body.slice(0, 200)}`;
  if (status === 408 || status === 429 || status >= 500) return { ok: false, retry: true, error };
  const hard = /invalid.*(address|recipient)|not a valid email|mailbox|suppress/i.test(body);
  return { ok: false, retry: false, hard, error };
}
