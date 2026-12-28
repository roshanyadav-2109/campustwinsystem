// People type "www." before an institution's address (www.tsnms.campustwin.org). Our own certificate covers one part before
// campustwin.org, not two, so the browser showed a security error (owner, 28 Dec 2026). Each such address gets its own free
// certificate from Cloudflare (a custom hostname on our zone), and the Worker entry sends it on to the address without www.
// Plain fetch only (no Next.js): the Worker entry imports this file.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

/** www.<one part>.campustwin.org -> the same page without www; null for every other address. */
export function withoutWww(address: string): string | null {
  const u = new URL(address), h = u.hostname.toLowerCase();
  if (!h.startsWith("www.") || !h.endsWith("." + BASE)) return null;
  const label = h.slice(4, -(BASE.length + 1));
  if (!label || label.includes(".") || h === "www." + BASE) return null;
  u.protocol = "https:"; u.hostname = `${label}.${BASE}`; u.port = "";
  return u.toString();
}

/** The www addresses that still need a certificate. */
export function missingWww(slugs: (string | null | undefined)[], have: string[]): string[] {
  const got = new Set(have.map((h) => h.toLowerCase()));
  return [...new Set(slugs.filter((s): s is string => !!s && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(s)).map((s) => `www.${s}.${BASE}`))].filter((h) => !got.has(h));
}

/** Ask Cloudflare for every missing one (20 at a time). Safe to run again; never throws. Gives the ones made. */
export async function registerWww(slugs: (string | null | undefined)[], ask: typeof fetch = fetch): Promise<string[]> {
  const token = process.env.CF_HOSTNAMES_TOKEN;
  if (!token || process.env.NEXT_PUBLIC_HOST_SUFFIX) return []; // the demo has no certificates of its own
  const url = `https://api.cloudflare.com/client/v4/zones/${process.env.CF_ZONE_ID || "050ebc71dec593c3b2c7f69399edf411"}/custom_hostnames`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const made: string[] = [];
  try {
    const have: string[] = [];
    for (let page = 1; page <= 40; page++) {
      const r = (await (await ask(`${url}?per_page=50&page=${page}`, { headers })).json()) as { success: boolean; result?: { hostname: string }[]; result_info?: { total_pages?: number } };
      if (!r.success) { console.error("www addresses: could not read the list"); return made; }
      have.push(...(r.result ?? []).map((x) => x.hostname));
      if (page >= (r.result_info?.total_pages ?? 1)) break;
    }
    for (const hostname of missingWww(slugs, have).slice(0, 20)) {
      const r = (await (await ask(url, { method: "POST", headers, body: JSON.stringify({ hostname, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } }) })).json()) as { success: boolean; errors?: { code: number; message: string }[] };
      if (r.success) made.push(hostname); else console.error("www address refused", hostname, r.errors?.[0]?.code, r.errors?.[0]?.message);
    }
  } catch (e) { console.error("www addresses", String(e).slice(0, 200)); }
  return made;
}
