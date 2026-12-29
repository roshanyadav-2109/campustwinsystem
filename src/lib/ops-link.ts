// Eternity Operations (ops.campustwin.org) addresses, built from CampusTwin. Operations has no institution
// subdomain: ?org=<slug> picks the institution on arrival (apps/ops proxy). Safe on server and client.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
export const OPS_ORIGIN = `https://ops${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}`;

/** https://ops.campustwin.org<path>?org=<slug> (any query already on path is kept). */
export function opsUrl(path: string, slug: string | null | undefined): string {
  const u = new URL(path.startsWith("/") && !path.startsWith("//") ? path : "/", OPS_ORIGIN);
  if (slug) u.searchParams.set("org", slug);
  return u.toString();
}

/** A page of Operations asked for in an address: a plain path on that site, else its first page. */
export const safeOpsPath = (p: string | null | undefined): string => (p && /^\/(?!\/)[A-Za-z0-9/_?=&-]*$/.test(p) ? p : "/");
/** The CampusTwin page that says "Redirecting you" and then opens that page of Operations in a new tab. */
export const goOps = (path = "/"): string => (path === "/" ? "/dashboard/operations" : `/dashboard/operations?to=${encodeURIComponent(path)}`);

// CampusTwin pages that open Operations for staff who work in that area there (src/lib/ops-redirect.ts). The front desk stays: its health room is here.
const AWAY: Record<string, string[]> = { transport: ["transport", "transport/riders"], library: ["library"], hostel: ["hostel"], inventory: ["inventory", "purchase"], gate: ["gate-scan"] };
/** Pages that lead nowhere but Operations for this person: a press opens it at once, without loading them first. */
export const opsOnly = (areas: string[]): Record<string, string> => (areas.includes("inventory") ? { "/dashboard/purchase": "/inventory/requests" } : {});
export const opsAway = (areas: string[]): string[] => areas.flatMap((a) => AWAY[a] ?? []).map((p) => `/dashboard/${p}`);

// First path parts that are Operations pages, never CampusTwin ones (CampusTwin's own pages are /dashboard/..., /login ...).
const OPS_PAGES = new Set(["hostel", "mess", "transport", "conductor", "library", "front-desk", "gate", "inventory", "facilities",
  "maintenance", "assets", "units", "people", "audit", "home"]);
const OWN_SITE = new RegExp(`^https://[a-z0-9-]+(\\.[a-z0-9-]+)*\\.${BASE.replace(/\./g, "\\.")}(/|$)`);

/**
 * Where a stored notification link opens from CampusTwin's inbox. Operations writes "/ops/<page>" or a bare Operations
 * page ("/hostel/passes") into the shared notification table; those open on ops.campustwin.org for this institution.
 * Absolute links on our own sites open as they are; other CampusTwin paths stay in-app. Anything else: no link.
 */
export function notificationHref(link: string | null | undefined, slug: string | null | undefined): { href: string; external: boolean } | null {
  const l = (link ?? "").trim();
  if (!l) return null;
  if (OWN_SITE.test(l)) return { href: l, external: !l.startsWith(`https://${slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/`) };
  if (!l.startsWith("/") || l.startsWith("//") || l.includes("\\")) return null;
  if (l === "/ops" || l.startsWith("/ops/") || l.startsWith("/ops?")) return { href: opsUrl(l.slice(4) || "/", slug), external: true };
  const first = l.slice(1).split(/[/?#]/)[0];
  if (OPS_PAGES.has(first)) return { href: opsUrl(l, slug), external: true };
  return { href: l, external: false };
}
