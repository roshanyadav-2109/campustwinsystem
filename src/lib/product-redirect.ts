import "server-only";
import { redirect } from "next/navigation";
import type { Session } from "@/lib/session";
import { opsUrl } from "@/lib/ops-link";

// Staff who work in another Eternity product's area open that area on the product's own site instead of CampusTwin's
// old staff screen. Students, parents and staff without the area keep the CampusTwin page.
export type Product = "ops" | "finance";

// Finance lives at finance.<base domain>. Its organisations are picked by id: /go?org=<organisation id>&next=<path>
// remembers the organisation, then opens the page (the database still decides whether this person belongs to it).
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
export const FINANCE_ORIGIN = `https://finance${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** https://finance.campustwin.org<path>, or through /go when the Finance organisation id is known. */
export function financeUrl(path: string, org?: string | null): string {
  const safe = path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") ? path : "/";
  if (org && UUID.test(org)) {
    const u = new URL("/go", FINANCE_ORIGIN);
    u.searchParams.set("org", org.toLowerCase());
    if (safe !== "/") u.searchParams.set("next", safe);
    return u.toString();
  }
  return new URL(safe, FINANCE_ORIGIN).toString();
}

export { opsUrl };

function areasOf(session: Session | null, product: Product): string[] {
  if (!session) return [];
  if (product === "ops") return session.opsAreas;
  return session.financeAreas ?? [];
}

export function staffIn(session: Session | null, product: Product, area: string): boolean {
  return !!session && session.role === "staff" && !session.support && areasOf(session, product).includes(area);
}

// Operations picks the institution by its address (slug); Finance by its organisation id (the caller's, else the session's books).
export function sendTo(product: Product, session: Session | null, area: string, path: string, financeOrg?: string | null): void {
  if (!staffIn(session, product, area)) return;
  redirect(product === "ops" ? opsUrl(path, session!.school.slug) : financeUrl(path, financeOrg ?? session!.financeOrg));
}

/** Where a CampusTwin link for this area points: Finance when this person works there (the school's fees are kept in Finance), else ours. */
export function financeHref(session: Session | null, area: string, financePath: string, ownHref: string): string {
  return staffIn(session, "finance", area) ? financeUrl(financePath, session!.financeOrg) : ownHref;
}
