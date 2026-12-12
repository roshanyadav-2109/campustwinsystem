import "server-only";
import { headers } from "next/headers";
import { serviceClient } from "@/lib/service";
import {
  BASE_DOMAIN, PUBLIC_SUPABASE, cfRegisterAndCheck, cfRemove, isOurHost, knownHost, lookupHost, mainAddress, rememberHost,
  type HostInfo, type Product,
} from "@/lib/custom-hosts";

// The organisation's own Placement address (0901, placements.youruni.ac.in) on the server: which organisation a custom
// host is, its main address for links, and the Cloudflare work after the main admin changes it. CampusTwin has the same
// in src/lib/web-address.ts.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || PUBLIC_SUPABASE.url;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLIC_SUPABASE.anon;

export async function customHost(host: string | null | undefined, fresh = false): Promise<HostInfo | null> {
  const h = (host ?? "").split(":")[0].toLowerCase();
  if (!h || isOurHost(h)) return null;
  const k = fresh ? undefined : knownHost(h);
  if (k) return k;
  const info = await lookupHost(h, URL_, ANON, fresh).catch(() => null);
  if (info) rememberHost(h, info);
  return info;
}

/** On an organisation's own Placement address: that organisation's id (every page then opens it). Null elsewhere. */
export async function hostOrg(): Promise<string | null> {
  const info = await customHost((await headers()).get("host"));
  return info?.product === "placement" ? info.org : null;
}

export async function liveCustomHost(host: string | null | undefined, product: Product): Promise<string | null> {
  const info = await customHost(host, true);
  return info && info.product === product && info.status === "live" ? (host ?? "").split(":")[0].toLowerCase() : null;
}

/** Where an organisation's Placement lives for links we make: its own address when chosen and live, else ours. */
export async function placementOrigin(org: string): Promise<string> {
  const m = await mainAddress("placement", org, URL_, ANON).catch(() => null);
  return m ? `https://${m.host}` : `https://placement${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE_DOMAIN}`;
}

type Row = { id: number; hostname: string; product: Product; status: string; cf_id: string | null; cf_route_id: string | null };

export async function refreshAddress(id: number): Promise<string | null> {
  const core = serviceClient("core");
  const { data } = await core.rpc("web_address_row", { p_id: id });
  const row = data as Row | null;
  if (!row) return null;
  const o = await cfRegisterAndCheck(row);
  await core.rpc("web_address_cf_update", { p_id: id, p_status: o.status, p_cf_id: o.cfId, p_route_id: o.routeId, p_error: o.error });
  return o.status;
}

export async function forgetAddress(old: { cf_id?: string | null; route_id?: string | null; hostname?: string } | null | undefined) {
  if (!old || (!old.cf_id && !old.route_id)) return;
  const ok = await cfRemove(old.cf_id, old.route_id);
  if (!ok) console.error("[web-address] could not remove from Cloudflare", old.hostname ?? "", old.cf_id ?? "", old.route_id ?? "");
}
