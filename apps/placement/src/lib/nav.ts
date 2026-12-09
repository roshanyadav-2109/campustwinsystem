import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";
import { navB } from "@/lib/nav-b";
import { navC } from "@/lib/nav-c";
import { navD } from "@/lib/nav-d";
import { navE } from "@/lib/nav-e";
import { navLinkD } from "@/lib/nav-linkd";

// The sidebar. Package A owns this file; every other package puts its own lines in src/lib/nav-<pkg>.ts (an array of
// NavEntry). A line shows when `show` says so for the signed-in person. `group` decides the heading; order inside a group is
// the order here (A's lines first, then B, C, D, E, then A's tail). The same href listed twice shows once (the first wins).
// Audiences: office (ctx.isOffice / isStaff / isHead / isFaculty), students (ctx.isStudent, pages under /s), recruiters
// (ctx.isRecruiter, pages under /r).
export type NavGroup = "My placement" | "Recruiter" | "Students" | "Companies" | "Drives" | "Offers" | "Training" | "Reports" | "Organisation";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["My placement", "Recruiter", "Students", "Companies", "Drives", "Offers", "Training", "Reports", "Organisation"];

const coreNav: NavEntry[] = [];

// Package A's own lines come last.
const tailNav: NavEntry[] = [
  // Head office group view (0898): only people who may see a trust group's figures
  { href: "/group", icon: "campuses", label: "Group", group: "Reports", show: (c) => c.groups.length > 0 },
  { href: "/office/settings", icon: "settings", label: "Settings", group: "Organisation", show: (c) => c.isHead },
  { href: "/settings/team", icon: "access", label: "Team and roles", group: "Organisation", show: (c) => c.isHead },
  { href: "/settings/audit", icon: "access", label: "Audit trail", group: "Organisation", show: (c) => c.isHead },
  { href: "/settings/access-log", icon: "access", label: "Access log", group: "Organisation", show: (c) => c.isHead },
  { href: "/settings/billing", icon: "fees", label: "Billing", group: "Organisation", show: (c) => c.isHead },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
  { href: "/console", icon: "pulse", label: "Eternity console", group: "Organisation", show: (c) => c.billing.platformOwner },
];

export const NAV: NavEntry[] = (() => {
  const seen = new Set<string>();
  return [...coreNav, ...navB, ...navC, ...navD, ...navE, ...navLinkD, ...tailNav].filter((e) => !seen.has(e.href) && !!seen.add(e.href));
})();
