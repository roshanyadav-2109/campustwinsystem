import "server-only";
import { createClient } from "@supabase/supabase-js";

// Which websites may show the tracking page in a frame (?embed=1). Default: none. The proxy (package A) can set
//   Content-Security-Policy: frame-ancestors <this list>  on /t/<token>?embed=1
// by calling embedAncestors(token). Results are kept for 5 minutes per server process.
const cache = new Map<string, { at: number; v: string }>();
export async function embedAncestors(token: string): Promise<string> {
  const hit = cache.get(token);
  if (hit && Date.now() - hit.at < 300_000) return hit.v;
  let v = "'none'";
  try {
    const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { db: { schema: "desk" }, auth: { persistSession: false } });
    const { data } = await c.rpc("embed_origins", { p_token: token });
    const list = ((data as string[] | null) ?? []).filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o));
    if (list.length) v = list.join(" ");
  } catch { /* deny */ }
  if (cache.size > 500) cache.clear();
  cache.set(token, { at: Date.now(), v });
  return v;
}
