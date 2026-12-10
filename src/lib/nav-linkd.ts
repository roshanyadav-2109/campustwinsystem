// Eternity Desk link (LINK-D, 0590): the office's Requests inbox and everyone's own requests. Listed in the menu only while
// the institution has the link on (lib/linkd-menu.ts hides them otherwise); the database decides who sees what.
import { AlertIcon, AnnounceIcon, AwardIcon, FeedbackIcon, ReportIcon } from "@/components/icons";
import type { RouteDef } from "@/core/routes";

export const LINKD_ROUTES: RouteDef[] = [
  // LINK-E: the institution overview across Eternity products (management and the head; menu-trim hides it from deputy-only positions)
  { href: "/dashboard/overview", icon: ReportIcon, labelKey: "nav.institutionOverview", roles: ["principal"], group: "home", types: ["head", "governing"] },
  { href: "/dashboard/requests", icon: AnnounceIcon, labelKey: "nav.requests", roles: ["principal", "office"], group: "campus", types: ["erp_coordinator", "head"] },
  { href: "/dashboard/my-requests", icon: FeedbackIcon, labelKey: "nav.myRequests", roles: ["student", "subject_teacher", "class_teacher", "principal", "office", "support", "transport", "management"], group: "home" },
  // Grievances (0905): students in every edition, parents too (the database refuses parents of college / university students
  // unless the institution allows them, and shows "not set up" when the campus has no linked Eternity Desk)
  { href: "/dashboard/grievances", icon: AlertIcon, labelKey: "nav.grievances", roles: ["student", "guardian"], group: "home" },
  // Certificates (0946): students ask (parents too, for school students); the office issues in Eternity Desk; the issued
  // certificate shows here. The database says "not set up" when the campus has no linked Eternity Desk.
  { href: "/dashboard/certificates", icon: AwardIcon, labelKey: "nav.certificates", roles: ["student", "guardian"], group: "home" },
];
