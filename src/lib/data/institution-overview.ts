import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/session";
import type { OverviewSection } from "@/lib/overview-format";

// Institution overview (LINK-E, public.institution_overview, 0601): one database call per section, each answer kept two
// minutes per campus and scope in this server copy. Who may see it is checked here BEFORE the kept answer is used (the
// database checks again on every real call), so a kept answer never reaches anyone else.
const TTL = 120_000;
const kept = new Map<string, { at: number; value: unknown }>();

/** Management (owner, chairman, chancellor) and the head (VC, principal, director), as app.is_management() or app.is_head():
 * a staff record with the principal role counts as head; someone who holds only a deputy head position does not. */
export function seesOverview(s: Session | null | undefined): boolean {
  return !!s && s.role === "staff" && (s.staffRole === "management" || s.isHead);
}

function keyOf(s: Session, section: string) {
  const wide = s.accessTypes.includes("governing") || s.accessTypes.includes("head") || s.isUniversityAdmin;
  return `${s.userId}:${s.schoolId}:${wide ? "u" : "c"}:${section}`;
}

async function load<T>(s: Session, section: string): Promise<T | null> {
  if (!seesOverview(s)) return null;
  const key = keyOf(s, section);
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("institution_overview" as never, { p_section: section } as never);
  if (error || !data) return null;
  kept.set(key, { at: Date.now(), value: data });
  if (kept.size > 500) kept.delete(kept.keys().next().value as string);
  return data as T;
}

export const overviewSections = (s: Session) => load<{ sections: OverviewSection[]; campuses: number; wide: boolean }>(s, "sections");
export const overviewSection = (s: Session, section: OverviewSection) =>
  load<{ section: string; shown: boolean; data?: unknown; campuses?: number }>(s, section);
