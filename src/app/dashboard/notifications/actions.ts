"use server";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { notificationHref } from "@/lib/ops-link";
import { higherWords } from "@/i18n/translate";
import type { Pref } from "@/app/dashboard/notifications/prefs-actions";

export type Note = { id: number; title: string; body: string; at: string; isNew: boolean; /** where it opens; Operations notices open on ops.campustwin.org */ to: { href: string; external: boolean } | null };
export type Inbox = { notes: Note[]; prefs: Pref[]; now: number };

/** The person's own notifications at this institution, newest first, and how they chose to be told. */
export async function inbox(): Promise<Inbox | null> {
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const [{ data, error }, { data: prefs }] = await Promise.all([supabase.rpc("my_notifications" as never, { p_limit: 100 } as never), supabase.rpc("my_notification_prefs" as never)]);
  if (error) return null;
  const rows = (data ?? []) as unknown as { id: number; title: string; body: string; link: string | null; created_at: string; read_at: string | null }[];
  return {
    notes: rows.map((r) => ({ id: r.id, title: r.title, body: r.body, at: r.created_at, isNew: !r.read_at, to: notificationHref(r.link, session.school.slug) })),
    prefs: ((prefs ?? []) as unknown as Pref[]).map((p) => ({ ...p, label: higherWords(p.label, session.school.edition) })),
    now: Date.now(),
  };
}
