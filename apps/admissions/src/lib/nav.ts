import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The sidebar. A line shows when `show` says so for the signed-in person; `group` decides the heading. Later packages (applications,
// selection, offers) add their lines here in plan order.
export type NavGroup = "Enquiries" | "Reports" | "Set-up" | "Organisation";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["Enquiries", "Reports", "Set-up", "Organisation"];

export const NAV: NavEntry[] = [
  { href: "/queue", icon: "pulse", label: "My follow-ups", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/leads", icon: "guardians", label: "All enquiries", group: "Enquiries", exact: true, show: (c) => c.isOffice },
  { href: "/leads/new", icon: "new", label: "New enquiry", group: "Enquiries", show: (c) => c.isCounsellor },
  { href: "/leads/duplicates", icon: "search", label: "Duplicates", group: "Enquiries", show: (c) => c.isHead },
  { href: "/leads/import", icon: "external", label: "Import", group: "Enquiries", show: (c) => c.isHead },
  { href: "/reports", icon: "overview", label: "Funnel", group: "Reports", show: (c) => c.isOffice },
  { href: "/setup/programmes", icon: "classes", label: "Programmes", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/sources", icon: "announcements", label: "Sources and campaigns", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/assignment", icon: "team", label: "Assignment rules", group: "Set-up", show: (c) => c.isHead },
  { href: "/setup/form", icon: "admissions", label: "Enquiry form", group: "Set-up", show: (c) => c.isHead },
  { href: "/settings/institution", icon: "settings", label: "Settings", group: "Organisation", show: (c) => c.isHead },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
];
