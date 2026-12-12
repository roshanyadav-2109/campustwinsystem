import "server-only";
import { coreClient } from "@/lib/auth/core-client";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import {
  BASE_DOMAIN, cfRegisterAndCheck, cfRemove, isOurHost, knownHost, lookupHost, mainAddress, rememberHost,
  type HostInfo, type Product,
} from "@/core/custom-hosts";

// The institution's own web address (0901) on the server: which institution a custom host is, its main address for links,
// and the Cloudflare work after the main admin adds, replaces or removes an address.

/** A custom host of ours (live or being checked), looked up if this Worker copy has not seen it yet. Null: not a custom host. */
export async function customHost(host: string | null | undefined, fresh = false): Promise<HostInfo | null> {
  const h = (host ?? "").split(":")[0].toLowerCase();
  if (!h || isOurHost(h)) return null;
  const k = fresh ? undefined : knownHost(h);
  if (k) return k;
  const info = await lookupHost(h, SUPABASE_URL, SUPABASE_ANON_KEY, fresh).catch(() => null);
  if (info) rememberHost(h, info);
  return info;
}

/** A custom host that is live for this product: the only kind sign-in may hand back to (the database checks again). */
export async function liveCustomHost(host: string | null | undefined, product: Product): Promise<string | null> {
  const info = await customHost(host, true);
  return info && info.product === product && info.status === "live" ? (host ?? "").split(":")[0].toLowerCase() : null;
}

/** Where an institution's CampusTwin lives for links we make: its own address when chosen and live, else ours. */
export async function campusOrigin(slug: string): Promise<string> {
  const m = await mainAddress("campustwin", slug, SUPABASE_URL, SUPABASE_ANON_KEY).catch(() => null);
  return m ? `https://${m.host}` : `https://${slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE_DOMAIN}`;
}

type Row = { id: number; hostname: string; product: Product; status: string; cf_id: string | null; cf_route_id: string | null };

/** Register the address with Cloudflare if needed and record where it stands. Returns the new status. */
export async function refreshAddress(id: number): Promise<string | null> {
  const core = coreClient();
  const { data } = await core.rpc("web_address_row", { p_id: id });
  const row = data as Row | null;
  if (!row) return null;
  const o = await cfRegisterAndCheck(row);
  await core.rpc("web_address_cf_update", { p_id: id, p_status: o.status, p_cf_id: o.cfId, p_route_id: o.routeId, p_error: o.error });
  return o.status;
}

/** Take a replaced or removed address off Cloudflare. A failure is logged; the address no longer resolves either way. */
export async function forgetAddress(old: { cf_id?: string | null; route_id?: string | null; hostname?: string } | null | undefined) {
  if (!old || (!old.cf_id && !old.route_id)) return;
  const ok = await cfRemove(old.cf_id, old.route_id);
  if (!ok) console.error("[web-address] could not remove from Cloudflare", old.hostname ?? "", old.cf_id ?? "", old.route_id ?? "");
}
