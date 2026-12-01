import "server-only";
import type { Session } from "@/lib/session";

// LINK-D: menu pages that exist only while an Eternity link is on for this campus (public.link_on_here, 0595).
// Kept a minute per campus in this Worker copy, like the other menu facts.
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
const KEYS = ["desk_campustwin_requests"];
const PAGES: Record<string, string[]> = { desk_campustwin_requests: ["/dashboard/requests", "/dashboard/my-requests"] };
const cache = new Map<string, { at: number; value: Promise<string[]> }>();

export function linkdHidden(session: Session, supabase: Rpc): Promise<string[]> {
  if (session.role === "guardian") return Promise.resolve(PAGES.desk_campustwin_requests);
  const key = `${session.userId}:${session.schoolId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = Promise.resolve(supabase.rpc("link_on_here", { p_keys: KEYS }))
    .then(({ data, error }) => { const on = error ? [] : ((data ?? []) as string[]); return KEYS.filter((k) => !on.includes(k)).flatMap((k) => PAGES[k]); })
    .catch(() => KEYS.flatMap((k) => PAGES[k]));
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return value;
}
