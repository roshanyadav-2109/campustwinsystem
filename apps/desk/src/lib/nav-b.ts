import type { NavEntry } from "@/lib/nav";

// Package B's sidebar lines (this file belongs to package B). nav.ts imports this array.
const admin = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isOwner || c.isDeskAdmin || c.isAdmin);
const works = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent"]);

export const navB: NavEntry[] = [
  { href: "/queues", icon: "team", label: "Queues", group: "Requests", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent", "viewer"]) },
  // Certificates asked for in CampusTwin, issued here; the register (0946)
  { href: "/certificates", icon: "classes", label: "Certificates", group: "Requests", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent", "viewer"]) },
  { href: "/canned", icon: "announcements", label: "Canned replies and macros", group: "Requests", show: works },
  { href: "/settings/types", icon: "settings", label: "Request types", group: "Organisation", show: admin },
  { href: "/settings/forms", icon: "settings", label: "Forms", group: "Organisation", show: admin },
  { href: "/settings/teams", icon: "team", label: "Teams", group: "Organisation", show: admin },
  { href: "/settings/rules", icon: "settings", label: "Assignment rules", group: "Organisation", show: admin },
  { href: "/settings/developer/requester", icon: "briefcase", label: "Requester API", group: "Organisation", show: admin },
];
