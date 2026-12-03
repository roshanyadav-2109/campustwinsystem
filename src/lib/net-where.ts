import "server-only";
import { headers } from "next/headers";

// Where a request comes from on the network, read by OUR server from Cloudflare (request.cf, else the
// visitor-location headers). Never from the browser. City and the IP point can be missing: the database then
// compares on country and network only.
export type NetWhere = { ip: string | null; loc: { asn?: string; isp?: string; country?: string; region?: string; city?: string; postal?: string; tz?: string; ilat?: string; ilng?: string } };

const dec = (s: string | null | undefined) => { if (!s) return undefined; try { return decodeURIComponent(s); } catch { return s; } };
const str = (v: unknown) => (v == null || v === "" ? undefined : String(v));

export async function netWhere(): Promise<NetWhere> {
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? (process.env.NODE_ENV === "development" ? (h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1") : null);
  let cf: Record<string, unknown> | undefined;
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    cf = getCloudflareContext().cf as Record<string, unknown> | undefined;
  } catch { cf = undefined; }   // local dev, or no Cloudflare context
  const pick = (key: string, header: string) => str(cf?.[key]) ?? dec(h.get(header));
  const country = pick("country", "cf-ipcountry");
  return {
    ip,
    loc: {
      asn: str(cf?.asn), isp: str(cf?.asOrganization),
      country: country && country !== "XX" && country !== "T1" ? country : undefined,
      region: pick("region", "cf-region"), city: pick("city", "cf-ipcity"), postal: pick("postalCode", "cf-postal-code"), tz: pick("timezone", "cf-timezone"),
      ilat: pick("latitude", "cf-iplatitude"), ilng: pick("longitude", "cf-iplongitude"),
    },
  };
}
