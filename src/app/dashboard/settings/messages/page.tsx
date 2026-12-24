import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ChannelState } from "@/components/settings/message-channels";
import { MessagesPage, type EventRow, type SentRow, type TemplateRow } from "@/components/settings/message-events";
import type { Channel, Provider } from "./actions";
import { untyped } from "@/lib/comms-db";

type SettingRow = { channel: Channel; provider: Provider; config: ChannelState["config"]; secret_id: string | null; daily_limit: number | null };
type DeliveryRow = { id: number; channel: string; provider: string; to_address: string | null; subject: string | null; status: string; attempts: number; last_error: string | null; created_at: string };

const STATUS: Record<string, string> = { queued: "Waiting", sending: "Sending", sent: "Sent", failed: "Failed", skipped: "Not sent" };

function mask(to: string | null) {
  if (!to) return "";
  if (to.includes("@")) { const [u, d] = to.split("@"); return `${u.slice(0, 2)}…@${d}`; }
  return to.length > 4 ? `…${to.slice(-4)}` : to;
}

// Settings → Messages and alerts (office edits; principal sees what was sent).
export default async function MessagesSettingsPage() {
  const denied = await guardTab("/dashboard/settings/messages");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const [setRes, delRes, typeRes, choiceRes, tplRes] = await Promise.all([
    untyped(supabase).schema("comms").from("notification_setting" as never).select("channel, provider, config, secret_id, daily_limit"),
    untyped(supabase).schema("comms").from("notification_delivery" as never).select("id, channel, provider, to_address, subject, status, attempts, last_error, created_at").order("created_at", { ascending: false }).limit(50),
    untyped(supabase).schema("comms").from("notification_event_type" as never).select("key, label, urgent, channels").neq("key", "test").order("sort"),
    untyped(supabase).schema("comms").from("notification_event_channel" as never).select("event_key, channel, enabled"),
    untyped(supabase).schema("comms").from("notification_template" as never).select("event_key, channel, subject, body, external_id").eq("school_id", session?.schoolId ?? 0),
  ]);
  const rows = (setRes.data ?? []) as unknown as SettingRow[];
  const channels: ChannelState[] = (["email", "sms", "whatsapp"] as Channel[]).map((c) => {
    const r = rows.find((x) => x.channel === c);
    return { channel: c, provider: r?.provider ?? "off", hasKeys: !!r?.secret_id, dailyLimit: r?.daily_limit ?? null, config: r?.config ?? {} };
  });
  const choices = (choiceRes.data ?? []) as unknown as { event_key: string; channel: Channel; enabled: boolean }[];
  const events: EventRow[] = ((typeRes.data ?? []) as unknown as { key: string; label: string; urgent: boolean; channels: string[] }[]).map((t) => {
    const on = (c: Channel) => choices.find((x) => x.event_key === t.key && x.channel === c)?.enabled ?? t.channels.includes(c);
    return { key: t.key, label: t.label, urgent: t.urgent, on: { sms: on("sms"), whatsapp: on("whatsapp"), email: on("email") } };
  });
  const templates: TemplateRow[] = ((tplRes.data ?? []) as unknown as { event_key: string; channel: TemplateRow["channel"]; subject: string | null; body: string; external_id: string | null }[])
    .map((t) => ({ event: t.event_key, channel: t.channel, subject: t.subject, body: t.body, externalId: t.external_id }));
  const deliveries = (delRes.data ?? []) as unknown as DeliveryRow[];
  const canEdit = session?.staffRole === "office";

  const { data: ng } = session?.school.higherEd ? await supabase.from("school").select("notify_guardians" as "id").eq("id", session.schoolId).maybeSingle() : { data: null };
  const guardiansOn = (ng as unknown as { notify_guardians: boolean } | null)?.notify_guardians ?? true;
  const sent: SentRow[] = deliveries.map((d) => ({
    id: d.id, when: new Date(d.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    way: `${d.channel === "sms" ? "SMS" : d.channel === "whatsapp" ? "WhatsApp" : "Email"}${d.provider === "log" ? ", trial" : ""}`, to: mask(d.to_address), subject: d.subject, status: d.status, word: STATUS[d.status] ?? d.status, error: d.last_error,
  }));
  return <MessagesPage channels={canEdit ? channels : []} events={canEdit ? events : []} templates={canEdit ? templates : []} sent={sent} canEdit={canEdit} parents={session?.school.higherEd && canEdit ? guardiansOn : null} />;
}
