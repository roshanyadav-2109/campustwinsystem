// TALK's own address: talk<short>.campustwin.org (talksnu, talkmit). A host is a TALK host when its single label
// starts with "talk" and is one of the TALK addresses the database lists (0244 talk_hosts, cached per Worker copy for a
// minute, so the proxy's fast path stays cheap). Safe on the server and in the proxy.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";

export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

/** The label of a talk<…>.campustwin.org host, or null (no database call). */
export function talkLabelOf(host: string | null | undefined): string | null {
  if (!host) return null;
  const h = host.split(":")[0].toLowerCase();
  if (!h.endsWith("." + BASE_DOMAIN)) return null;
  let label = h.slice(0, -(BASE_DOMAIN.length + 1));
  // the demo's addresses carry an ending (talkvnu-sbx); the database knows the TALK by its plain name
  const end = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";
  if (end && label.endsWith(end)) label = label.slice(0, -end.length);
  return /^talk[a-z0-9-]{1,36}$/.test(label) ? label : null;
}

let cached: { at: number; hosts: Promise<Set<string>> } | null = null;
function talkHosts(): Promise<Set<string>> {
  const now = Date.now();
  if (cached && now - cached.at < 60_000) return cached.hosts;
  const hosts = fetch(`${SUPABASE_URL}/rest/v1/rpc/talk_hosts`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
    body: "{}",
  }).then(async (r) => {
    if (!r.ok) throw new Error(`talk_hosts ${r.status}`);
    return new Set(((await r.json()) as string[]).map((x) => String(x)));
  });
  cached = { at: now, hosts };
  hosts.catch(() => { if (cached?.hosts === hosts) cached = null; });
  return hosts;
}

/** The TALK label of this host when it is a real TALK address, else null. */
export async function talkHostLabel(host: string | null | undefined): Promise<string | null> {
  const label = talkLabelOf(host);
  if (!label) return null;
  try { return (await talkHosts()).has(label) ? label : null; } catch { return null; }
}

/** The address of a TALK. */
export const talkUrl = (label: string, path = "/") => `https://${label}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE_DOMAIN}${path}`;

/** Inside the ERP on a campustwin.org site, TALK lives at its own address; elsewhere (localhost, other hosts) it stays
 *  under /dashboard/talk. Returns where to send someone, or null to stay. */
export function talkRedirect(siteHost: string | null | undefined, talkHost: string | null | undefined, path = "/"): string | null {
  if (!talkHost || !siteHost) return null;
  const h = siteHost.split(":")[0].toLowerCase();
  if (!h.endsWith("." + BASE_DOMAIN)) return null;
  return talkUrl(talkHost, path);
}
