// Eternity Desk inbound mail Worker.
//
// Cloudflare Email Routing (catch-all on mail.campustwin.org) hands every message to email().
// Order matters: everything that can reject the message at SMTP time (size, wrong domain, unknown
// address) happens BEFORE anything is parsed or stored, because setReject must be called before
// email() returns. Then: parse, store the raw message and attachments in the private bucket, and make
// ONE signed call to the Desk app, which owns all rules and the database (this Worker has no database
// key). The Desk app decides: ticket, thread, hold for review, or ignore (loops, auto-replies).

import { parseMail } from "./parse";
import { hmacHex, signCall, verifyReplyToken } from "./sign";

type R2Like = { put(key: string, value: ArrayBuffer | Uint8Array, opts?: unknown): Promise<unknown>; delete(keys: string | string[]): Promise<void> };
export interface Env {
  MAIL_R2: R2Like;
  DESK_MAIL_HMAC: string;
  DESK_INGEST_URL: string;
  MAIL_DOMAIN: string;
  MAX_RAW_BYTES: string;
  MAX_ATTACHMENTS: string;
  MAX_ATTACHMENT_BYTES: string;
  MAX_TEXT_BYTES: string;
}
type Msg = {
  from: string; to: string; headers: Headers; raw: ReadableStream; rawSize: number;
  setReject(reason: string): void;
};

const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function callDesk(env: Env, payload: unknown): Promise<{ status: number; json: any }> {
  const body = JSON.stringify(payload);
  const { ts, sig } = await signCall(env.DESK_MAIL_HMAC, body);
  const res = await fetch(env.DESK_INGEST_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-desk-mail-ts": ts, "x-desk-mail-sig": sig },
    body,
  });
  let json: any = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

// Cron (every five minutes, set in wrangler.jsonc): send queued outbox mail, and once a day remove raw copies past their keep period.
async function scheduled(_event: unknown, env: Env): Promise<void> {
  await callDesk(env, { op: "drain" }).catch(() => null);
  const now = new Date();
  if (now.getUTCHours() === 21 && now.getUTCMinutes() < 5) {
    const due = await callDesk(env, { op: "raw_due" }).catch(() => null);
    const rows: { id: number; raw_key: string }[] = due?.json?.rows ?? [];
    const keys = rows.map((r) => r.raw_key).filter((k) => /^mail\/raw\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.eml$/.test(k));
    if (keys.length) {
      await env.MAIL_R2.delete(keys);
      await callDesk(env, { op: "raw_done", ids: rows.map((r) => r.id) }).catch(() => null);
    }
  }
}

export default {
  scheduled,
  async email(message: Msg, env: Env): Promise<void> {
    const maxRaw = num(env.MAX_RAW_BYTES, 20 * 1024 * 1024);
    if (message.rawSize > maxRaw) { message.setReject("552 5.3.4 Message too large"); return; }

    const to = (message.to || "").toLowerCase().trim();
    const at = to.lastIndexOf("@");
    const local = at > 0 ? to.slice(0, at) : "";
    const domain = at > 0 ? to.slice(at + 1) : "";
    if (!local || domain !== env.MAIL_DOMAIN.toLowerCase()) { message.setReject("550 5.1.1 Address not found"); return; }

    // plus-addressing: <alias>+<tag>
    const plus = local.indexOf("+");
    const base = plus === -1 ? local : local.slice(0, plus);
    const tag = plus === -1 ? "" : local.slice(plus + 1);

    let replyTicket: string | null = null;
    if (base === "reply") {
      replyTicket = await verifyReplyToken(env.DESK_MAIL_HMAC, tag);
      if (!replyTicket) { message.setReject("550 5.1.1 Address not found"); return; }
    } else {
      const r = await callDesk(env, { op: "resolve", local: base });
      if (r.status >= 500 || r.status === 0) { message.setReject("451 4.3.0 Temporary problem, try again later"); return; }
      if (!r.json?.ok) { message.setReject("550 5.1.1 Address not found"); return; }
    }

    // From here on the address is good. Parse and store.
    const raw = await new Response(message.raw).arrayBuffer();
    const parsed = await parseMail(raw, {
      maxAttachments: num(env.MAX_ATTACHMENTS, 10),
      maxAttachmentBytes: num(env.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024),
      maxTextBytes: num(env.MAX_TEXT_BYTES, 100 * 1024),
    });

    const now = new Date();
    const folder = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const id = crypto.randomUUID();
    const rawKey = `mail/raw/${folder}/${id}.eml`;
    const stored: string[] = [];
    try {
      await env.MAIL_R2.put(rawKey, raw, { httpMetadata: { contentType: "message/rfc822" } });
      stored.push(rawKey);
      const atts: { key: string; name: string; mime: string; size: number; inline: boolean; sha256: string }[] = [];
      let n = 0;
      for (const a of parsed.attachments) {
        n += 1;
        const key = `mail/att/${folder}/${id}/${n}-${a.name}`;
        await env.MAIL_R2.put(key, a.content, { httpMetadata: { contentType: a.mime, contentDisposition: "attachment" } });
        stored.push(key);
        atts.push({ key, name: a.name, mime: a.mime, size: a.size, inline: a.inline, sha256: hex(await crypto.subtle.digest("SHA-256", a.content)) });
      }
      const bodyHash = await hmacHex("body", `${parsed.from.address}|${parsed.subject}|${parsed.textTrimmed}`);
      const r = await callDesk(env, {
        op: "ingest",
        to_local: base,
        reply_ticket_id: replyTicket,
        envelope_from: (message.from || "").toLowerCase().slice(0, 254),
        message_id: parsed.messageId,
        in_reply_to: parsed.inReplyTo,
        references: parsed.references,
        from_address: parsed.from.address,
        from_name: parsed.from.name,
        subject: parsed.subject,
        body_text: parsed.text,
        body_trimmed: parsed.textTrimmed,
        had_html: parsed.hadHtml,
        headers: parsed.headers,
        auth: parsed.auth,
        body_hash: bodyHash,
        attachments: atts,
        dropped: parsed.droppedAttachments,
        raw_key: rawKey,
        received_at: now.toISOString(),
      });
      if (r.status >= 500 || r.status === 0) throw new Error("desk unavailable");
      if (!r.json?.ok) {
        await env.MAIL_R2.delete(stored);
        message.setReject("550 5.7.1 Message not accepted");
      }
    } catch {
      try { await env.MAIL_R2.delete(stored); } catch { /* best effort */ }
      message.setReject("451 4.3.0 Temporary problem, try again later");
    }
  },
};
