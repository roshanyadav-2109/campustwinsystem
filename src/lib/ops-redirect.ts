import "server-only";
import { redirect } from "next/navigation";
import type { Session } from "@/lib/session";
import { opsUrl } from "@/lib/ops-link";

// Eternity Operations package F: a staff member who works in an Operations area here (0430 ops_my_access) opens that
// area's desk on ops.campustwin.org instead of CampusTwin's old staff screen. Students, parents and staff without the
// area keep the CampusTwin page. The area's module must be on (the database already leaves switched-off areas out).
export function opsStaffIn(session: Session | null, area: string): boolean {
  return !!session && session.role === "staff" && !session.support && session.opsAreas.includes(area);
}

export function sendToOps(session: Session | null, area: string, path: string): void {
  if (opsStaffIn(session, area)) redirect(opsUrl(path, session!.school.slug));
}
