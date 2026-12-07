import "server-only";
import type { Session } from "@/lib/session";
import { staffIn, sendTo } from "@/lib/product-redirect";

// Eternity Operations package F: a staff member who works in an Operations area here (0430 ops_my_access) opens that
// area's desk on ops.campustwin.org instead of CampusTwin's old staff screen. Students, parents and staff without the
// area keep the CampusTwin page. The area's module must be on (the database already leaves switched-off areas out).
// The general version for every product is in product-redirect.ts.
export function opsStaffIn(session: Session | null, area: string): boolean {
  return staffIn(session, "ops", area);
}

export function sendToOps(session: Session | null, area: string, path: string): void {
  sendTo("ops", session, area, path);
}
