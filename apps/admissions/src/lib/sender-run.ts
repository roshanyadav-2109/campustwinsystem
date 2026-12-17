import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serviceClient } from "@/lib/service";
import { isDemoBuild, sendMessage, type Message } from "@/lib/senders";

// The sender (1049): asks the database for due messages (adm.sender_claim: rate per minute, daily cap, quiet hours, opt-out), sends each
// through the institution's provider and records the answer (adm.sender_settle). Runs from the Worker's schedule (cf-worker.ts, every
// few minutes, through /api/connectors/drain) and right after the office makes messages (after()). Bounded: at most `rounds` claims of 50,
// six sends at a time. The demo never runs it.
type Claimed = { id: number; attempt: number; org_id: string; channel: Message["channel"]; provider: string; to_addr: string; subject: string | null; body: string; template_ref: string | null; config: Record<string, unknown> | null; secret: string | null };

export async function drainOutbox(rounds = 4): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  if (isDemoBuild()) return { sent, failed };
  const db = serviceClient("adm");
  for (let r = 0; r < rounds; r++) {
    const { data, error } = await db.rpc("sender_claim", { p_limit: 50 });
    if (error || !Array.isArray(data) || !data.length) break;
    const rows = data as Claimed[];
    for (let i = 0; i < rows.length; i += 6) {
      await Promise.all(rows.slice(i, i + 6).map(async (m) => {
        const res = await sendMessage({ channel: m.channel, provider: m.provider, to: m.to_addr, subject: m.subject, body: m.body, templateRef: m.template_ref, config: m.config, secret: m.secret });
        if (res.ok) sent++; else failed++;
        await db.rpc("sender_settle", { p_id: m.id, p_attempt: m.attempt, p_ok: res.ok, p_ref: res.ok ? res.ref : null, p_error: res.ok ? null : res.error, p_retry: res.ok ? false : res.retry });
      }));
    }
    if (rows.length < 50) break;
  }
  return { sent, failed };
}

// The Worker's own schedule calls /api/connectors/drain with this header (a value only the Worker, holding the service key, can make).
export function drainToken(): string {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return k ? createHmac("sha256", k).update("eternity-admissions:drain").digest("hex") : "";
}
export function drainAllowed(header: string | null): boolean {
  const want = drainToken();
  if (!want || !header) return false;
  const a = Buffer.from(want), b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}
