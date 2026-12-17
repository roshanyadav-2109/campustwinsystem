import "server-only";

// Delivery notices from the providers (1049, /api/connectors/status/<key>), read into one shape for adm.sender_status:
//   {ref, status: sent | delivered | read | failed, reason}  and  {stop_phone} / {stop_email} when the person replied STOP or unsubscribed.
// Shapes: WhatsApp Cloud API (entry.changes.value.statuses / messages), Twilio (form: MessageSid, MessageStatus), SendGrid (event list),
// Resend (type email.*), Gupshup (message-event, and SMS delivery reports), MSG91 (data[].requestId + numbers), Interakt
// (message_api_*), and a plain {ref, status, reason} for anything else (a provider set up to post that, or a relay like Zapier).
export type Notice = { ref?: string; status?: string; reason?: string; stop_phone?: string; stop_email?: string };

const STOP = /^\s*(stop|unsubscribe|stop all|optout|opt out)\s*$/i;
const norm = (v: unknown): string | undefined => {
  const x = String(v ?? "").toLowerCase();
  if (/^(read|seen|opened)$/.test(x)) return "read";
  if (/^(delivered|delivrd|delivery|success|1)$/.test(x)) return "delivered";
  if (/^(failed|undelivered|undeliv|bounced?|bounce|dropped|rejected|expired|error|2|16|fail)$/.test(x)) return "failed";
  if (/^(sent|queued|accepted|submitted|enqueued)$/.test(x)) return "sent";
  return undefined;
};
const str = (v: unknown) => (v == null ? "" : String(v)).slice(0, 200);

export function readNotices(body: unknown, form: URLSearchParams | null): Notice[] {
  const out: Notice[] = [];
  const push = (n: Notice) => { if (n.ref || n.stop_phone || n.stop_email) out.push(n); };
  if (form && (form.get("MessageSid") || form.get("SmsSid"))) {
    const from = form.get("From") ?? "";
    if (form.get("Body") && STOP.test(form.get("Body") ?? "")) push({ stop_phone: from.replace(/^whatsapp:/, "") });
    else push({ ref: str(form.get("MessageSid") ?? form.get("SmsSid")), status: norm(form.get("MessageStatus") ?? form.get("SmsStatus")), reason: form.get("ErrorCode") ? `Twilio error ${form.get("ErrorCode")}` : undefined });
    return out;
  }
  if (form && form.get("data")) { try { body = JSON.parse(form.get("data") ?? ""); } catch { /* not JSON */ } }
  if (form && (form.get("externalId") || form.get("status"))) push({ ref: str(form.get("externalId")), status: norm(form.get("status")), reason: str(form.get("cause")) || undefined });
  const list = Array.isArray(body) ? body : [body];
  for (const b of list) {
    if (!b || typeof b !== "object") continue;
    const o = b as Record<string, unknown>;
    // WhatsApp Cloud API
    if (Array.isArray(o.entry)) {
      for (const e of o.entry as { changes?: { value?: { statuses?: Record<string, unknown>[]; messages?: Record<string, unknown>[] } }[] }[]) {
        for (const ch of e.changes ?? []) {
          for (const st of ch.value?.statuses ?? []) push({ ref: str(st.id), status: norm(st.status), reason: str((st.errors as { title?: string }[] | undefined)?.[0]?.title) || undefined });
          for (const mm of ch.value?.messages ?? []) {
            const t = (mm.text as { body?: string } | undefined)?.body ?? (mm.button as { text?: string } | undefined)?.text ?? "";
            if (STOP.test(t)) push({ stop_phone: str(mm.from) });
          }
        }
      }
      continue;
    }
    // SendGrid event list
    if (o.sg_message_id || (o.event && o.email)) {
      if (o.event === "unsubscribe" || o.event === "group_unsubscribe" || o.event === "spamreport") push({ stop_email: str(o.email) });
      else push({ ref: str(o.sg_message_id).split(".")[0], status: norm(o.event === "open" ? "read" : o.event), reason: str(o.reason) || undefined });
      continue;
    }
    // Resend
    if (typeof o.type === "string" && o.type.startsWith("email.")) {
      const d = (o.data ?? {}) as Record<string, unknown>;
      if (o.type === "email.complained") { const to = Array.isArray(d.to) ? d.to[0] : d.to; push({ stop_email: str(to) }); continue; }
      push({ ref: str(d.email_id), status: norm(o.type === "email.delivered" ? "delivered" : o.type === "email.opened" ? "read" : o.type === "email.bounced" ? "bounced" : o.type === "email.sent" ? "sent" : ""),
             reason: o.type === "email.bounced" ? "Bounced" : undefined });
      continue;
    }
    // Gupshup WhatsApp
    if (o.type === "message-event" || o.type === "message") {
      const p = (o.payload ?? {}) as Record<string, unknown>;
      if (o.type === "message") { const t = (p.payload as { text?: string } | undefined)?.text ?? ""; if (STOP.test(t)) push({ stop_phone: str(p.source ?? (p.sender as { phone?: string } | undefined)?.phone) }); continue; }
      push({ ref: str(p.gsId ?? p.id), status: norm(p.type), reason: str((p.payload as { reason?: string } | undefined)?.reason) || undefined });
      continue;
    }
    // Interakt
    if (typeof o.type === "string" && o.type.startsWith("message_api_")) {
      const msg = ((o.data as { message?: Record<string, unknown> } | undefined)?.message ?? {}) as Record<string, unknown>;
      push({ ref: str(msg.id), status: norm(o.type.replace("message_api_", "")), reason: str(msg.channel_failure_reason) || undefined });
      continue;
    }
    // MSG91 delivery report
    if (o.requestId || o.reqId) {
      const nums = (o.numbers ?? o.report ?? []) as { status?: unknown; desc?: string }[];
      const n0 = Array.isArray(nums) ? nums[0] : undefined;
      push({ ref: str(o.requestId ?? o.reqId), status: norm(n0?.desc ?? n0?.status), reason: n0?.desc && norm(n0.desc) === "failed" ? str(n0.desc) : undefined });
      continue;
    }
    // plain shape
    if (o.ref || o.stop_phone || o.stop_email) push({ ref: o.ref ? str(o.ref) : undefined, status: norm(o.status), reason: o.reason ? str(o.reason) : undefined,
      stop_phone: o.stop_phone ? str(o.stop_phone) : undefined, stop_email: o.stop_email ? str(o.stop_email) : undefined });
  }
  return out.slice(0, 500);
}
