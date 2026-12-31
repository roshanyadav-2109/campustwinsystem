import { isClosed } from "@/lib/closed";
import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The sidebar. A line shows when `show` says so for the signed-in person; `group` decides the heading. Later packages (applications,
// selection, offers) add their lines here in plan order.
export type NavGroup = "Enquiries" | "Applications" | "Selection" | "Offers" | "Reports" | "Intelligence" | "Set-up" | "Organisation";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["Enquiries", "Applications", "Selection", "Offers", "Reports", "Intelligence", "Set-up", "Organisation"];

const LINES: NavEntry[] = [
  { href: "/queue", icon: "pulse", label: "My follow-ups", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/leads", icon: "guardians", label: "All enquiries", group: "Enquiries", exact: true, show: (c) => c.isOffice },
  { href: "/leads/new", icon: "new", label: "New enquiry", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/tasks", icon: "attendance", label: "My tasks", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/leads/feeds", icon: "external", label: "Leads from other sites", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/events", icon: "attendance", label: "Events and visits", group: "Enquiries", show: (c) => c.isOffice },
  { href: "/partners", icon: "team", label: "Partners", group: "Enquiries", show: (c) => c.isOffice },
  { href: "/messages", icon: "announcements", label: "Messages", group: "Enquiries", show: (c) => c.isHead },
  { href: "/leads/duplicates", icon: "search", label: "Duplicates", group: "Enquiries", show: (c) => c.isHead },
  { href: "/leads/import", icon: "external", label: "Import", group: "Enquiries", show: (c) => c.isHead },
  { href: "/applications", icon: "admissions", label: "Applications", group: "Applications", show: (c) => c.isOffice },
  { href: "/verify", icon: "attendance", label: "Documents to check", group: "Applications", show: (c) => c.isVerifier },
  { href: "/selection/slots", icon: "attendance", label: "Tests and interviews", group: "Selection", show: (c) => c.isOffice },
  { href: "/selection/tests", icon: "exams", label: "Online tests", group: "Selection", show: (c) => c.isOffice },
  { href: "/selection/rules", icon: "exams", label: "Merit rules", group: "Selection", show: (c) => c.isHead },
  { href: "/selection/seats", icon: "classes", label: "Seats", group: "Selection", show: (c) => c.isOffice },
  { href: "/selection/rounds", icon: "overview", label: "Merit rounds", group: "Selection", show: (c) => c.isOffice },
  { href: "/selection/cap", icon: "guardians", label: "State counselling", group: "Selection", show: (c) => c.isOffice },
  { href: "/offers", icon: "admissions", label: "Offers", group: "Offers", exact: true, show: (c) => c.isOffice },
  { href: "/offers/requests", icon: "announcements", label: "Requests", group: "Offers", show: (c) => c.isOffice },
  { href: "/scholarships", icon: "exams", label: "Scholarships", group: "Offers", show: (c) => c.isOffice },
  { href: "/offers/loans", icon: "admissions", label: "Loans and EMI", group: "Offers", show: (c) => c.isOffice },
  { href: "/reports", icon: "overview", label: "From enquiry to admission", group: "Reports", show: (c) => c.isOffice },
  // always there (owner, 28 Dec 2026); a feature not switched on opens the offer to buy it
  { href: "/ai", icon: "wallet", label: "Wallet and features", group: "Intelligence", exact: true, show: (c) => c.isHead },
  { href: "/ai/calling", icon: "phone-fill", label: "AI calling", group: "Intelligence", show: (c) => c.isCounsellor },
  { href: "/ai/summaries", icon: "file", label: "Call summaries", group: "Intelligence", show: (c) => c.isCounsellor },
  { href: "/setup/programmes", icon: "classes", label: "Programmes", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/sources", icon: "announcements", label: "Sources and campaigns", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/journeys", icon: "pulse", label: "Automatic follow-ups", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/automation", icon: "pulse", label: "Simple reminders", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/scoring", icon: "exams", label: "Hot, warm, cold", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/feeds", icon: "external", label: "Leads from other sites: set-up", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/assignment", icon: "team", label: "Assignment rules", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/form", icon: "announcements", label: "Enquiry form", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/forms", icon: "admissions", label: "Application forms", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/documents", icon: "exams", label: "Document checklist", group: "Set-up", show: (c) => c.isHead },
  { href: "/settings/institution", icon: "settings", label: "Settings", group: "Organisation", exact: true, show: (c) => c.isHead },
  { href: "/settings/developer", icon: "external", label: "Developer", group: "Organisation", show: (c) => c.isHead },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
];
// a line switched off for the institution (1181) is left out
export const NAV: NavEntry[] = LINES.map((e) => ({ ...e, show: (c) => !isClosed(c.closed, e.href) && e.show(c) }));
