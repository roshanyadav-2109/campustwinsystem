import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";
import { navB } from "@/lib/nav-b";
import { navC } from "@/lib/nav-c";
import { navD } from "@/lib/nav-d";
import { navE } from "@/lib/nav-e";
import { navF } from "@/lib/nav-f";
import { navG } from "@/lib/nav-g";

// The sidebar. Package A owns this file; every other package puts its own lines in src/lib/nav-<pkg>.ts (an array of
// NavEntry, empty until the package adds lines). A line shows when `show` says so for the signed-in person.
// `group` decides the heading; order inside a group is the order here (A's lines first, then B, C, D, E, F, then A's tail).
// The same href listed twice shows once (the first wins), so a package can take over a line A listed.
export type NavGroup = "Requests" | "Cases" | "Files and tasks" | "Help centre" | "Reports" | "Organisation";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["Requests", "Cases", "Files and tasks", "Help centre", "Reports", "Organisation"];

// Anyone with a role in the organisation (the database decides what each row shows).
const anyRole = (c: Ctx) => c.setUp && (c.isAdmin || c.hasAny(["owner", "desk_admin", "team_lead", "agent", "committee_member", "ombudsperson", "viewer"]));

const coreNav: NavEntry[] = [
  { href: "/tickets", icon: "announcements", label: "All requests", group: "Requests", show: anyRole },
  { href: "/tickets/new", icon: "new", label: "Log a request", group: "Requests", exact: true, show: (c) => c.setUp && c.canWork },
  { href: "/articles", icon: "library", label: "Articles", group: "Help centre", show: anyRole },
  { href: "/reports", icon: "overview", label: "Reports", group: "Reports", show: anyRole },
  // Head office group view (0878): only people who may see a trust group's figures
  { href: "/group", icon: "campuses", label: "Group", group: "Reports", show: (c) => c.groups.length > 0 },
];

// Package A's own lines (audit trail, devices, settings, console) come last in their group.
const tailNav: NavEntry[] = [
  { href: "/audit", icon: "access", label: "Audit trail", group: "Organisation", show: (c) => c.isAdmin || c.isOwner },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
  { href: "/settings", icon: "settings", label: "Settings", group: "Organisation", show: (c) => c.isAdmin || c.isOwner },
  { href: "/console", icon: "pulse", label: "Eternity console", group: "Organisation", show: (c) => c.billing.platformOwner },
];

export const NAV: NavEntry[] = (() => {
  const seen = new Set<string>();
  return [...coreNav, ...navB, ...navC, ...navD, ...navE, ...navF, ...navG, ...tailNav].filter((e) => !seen.has(e.href) && !!seen.add(e.href));
})();
