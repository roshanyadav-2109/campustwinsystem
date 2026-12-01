import "server-only";
import { serviceClient } from "@/lib/service";
import { renderTemplate, type TemplateRow, type Vars } from "./render";
import { send, type ProviderCreds } from "./sender";
import { replyAddress, tagSubject } from "./thread";

// Sends queued outbox rows in small batches. Called every five minutes by the mail Worker's cron through the signed
// ingest route (op "drain"). When no sender is on there is nothing queued (rows are written 'not_sent'), so this is
// one cheap query. Each row is rendered here with the Eternity house layout, then handed to the institution's provider.

/* eslint-disable @typescript-eslint/no-explicit-any */
const BASE = () => (process.env.DESK_PUBLIC_URL || "https://desk.campustwin.org").replace(/\/+$/, "");
const MAIL_DOMAIN = () => process.env.DESK_MAIL_DOMAIN || "mail.campustwin.org";
const SYSTEM_KEYS = new Set(["ack", "status_in_progress", "status_waiting", "status_resolved", "csat_request", "escalation_internal", "statutory_notice", "committee_notice", "decision_notice", "appeal_notice", "rejected_unknown_sender"]);
const STATUS_LABEL: Record<string, string> = { open: "Received", in_progress: "In progress", waiting: "Waiting on you", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };

const dateIn = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

export async function drainOutbox(limit = 10): Promise<{ claimed: number; sent: number; failed: number }> {
  const sb = serviceClient("desk") as any;
  const secret = process.env.DESK_MAIL_HMAC ?? "";
  const { data: rows, error } = await sb.rpc("mail_outbox_claim", { p_limit: limit });
  if (error || !rows?.length) return { claimed: 0, sent: 0, failed: 0 };
  let sent = 0, failed = 0;
  for (const row of rows as any[]) {
    const done = (ok: boolean, o: { providerId?: string | null; error?: string; retry?: boolean; hard?: boolean; mid?: string | null; subject?: string; html?: string; text?: string }) =>
      sb.rpc("mail_outbox_done", { p_id: row.id, p_ok: ok, p_provider_id: o.providerId ?? null, p_error: o.error ?? null, p_retry: !!o.retry, p_hard: !!o.hard,
        p_message_id: o.mid ?? null, p_subject: o.subject ?? null, p_html: o.html ?? null, p_text: o.text ?? null });
    try {
      const { data: ctx } = await sb.rpc("mail_outbox_context", { p_id: row.id });
      const sender = ctx?.sender as (ProviderCreds & { from_name: string; from_address: string; enabled: boolean }) | null;
      if (!ctx || !sender?.enabled) { await done(false, { error: "Sender is off", retry: false }); failed++; continue; }
      const p = (ctx.outbox.payload ?? {}) as Record<string, string>;
      const token = p.token ?? ctx.ticket_public_token;
      const trackUrl = token ? `${BASE()}/t/${token}` : "";
      const vars: Vars = {
        ref: p.ref, subject: p.subject, requester_name: p.requester_name, institution: ctx.branding.name, agent_name: p.agent_name, message: p.message,
        expected_by: dateIn(p.expected_by), track_url: trackUrl, reopen_url: trackUrl ? trackUrl + "?reopen=1" : "", csat_url: trackUrl ? trackUrl + "?rate=1" : "",
        address: "", support_email: sender.from_address, reopen_days: p.reopen_days,
      };
      const tpl = ctx.template as TemplateRow;
      const out = renderTemplate(tpl, {
        vars, branding: { name: ctx.branding.name, color: ctx.branding.colour, supportEmail: sender.from_address },
        status: ctx.ticket_status ?? p.status ?? "open", statusLabel: STATUS_LABEL[ctx.ticket_status ?? p.status ?? "open"], confidential: !!ctx.outbox.confidential,
      });
      const subject = p.ref ? tagSubject(p.ref, out.subject) : out.subject;
      const system = SYSTEM_KEYS.has(row.template_key);
      const headers: Record<string, string> = system ? { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" } : {};
      // thread to our last message on the ticket
      if (row.ticket_id) {
        const { data: last } = await sb.from("mail_message").select("message_id").eq("ticket_id", row.ticket_id).not("message_id", "is", null).order("received_at", { ascending: false }).limit(1);
        const mid = last?.[0]?.message_id;
        if (mid) { headers["In-Reply-To"] = `<${mid}>`; headers["References"] = `<${mid}>`; }
      }
      const mid = `${row.id}.${crypto.randomUUID()}@${MAIL_DOMAIN()}`;
      headers["Message-ID"] = `<${mid}>`;
      const replyTo = row.ticket_id && secret && !["escalation_internal", "committee_notice"].includes(row.template_key) ? await replyAddress(secret, row.ticket_id, MAIL_DOMAIN()) : undefined;
      const r = await send(sender, { from: { name: sender.from_name, address: sender.from_address }, to: row.email, replyTo, subject, html: out.html, text: out.text, headers });
      if (r.ok) { await done(true, { providerId: r.providerId, mid, subject, html: out.html, text: out.text }); sent++; }
      else { await done(false, { error: r.error, retry: r.retry, hard: r.hard }); failed++; }
    } catch (e) {
      await done(false, { error: String((e as Error)?.message ?? e).slice(0, 250), retry: true }); failed++;
    }
  }
  return { claimed: rows.length, sent, failed };
}
