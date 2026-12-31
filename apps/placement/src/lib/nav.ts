import { isClosed } from "@/lib/closed";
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
export type NavGroup = "My placement" | "Recruiter" | "Students" | "Companies" | "Drives" | "Offers" | "Training" | "Reports" | "Organisation" | "IT";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["My placement", "Recruiter", "Students", "Companies", "Drives", "Offers", "Training", "Reports", "Organisation", "IT"];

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

// The IT coordinator (0978): settings and fixes, never students, offers or salaries. Someone who also has a real role sees
// these under their normal menu; lines they already have show once. Issues and tickets to Eternity also open for the head.
const itNav: NavEntry[] = [
  { href: "/it", icon: "settings", label: "IT home", group: "IT", exact: true, show: (c) => (c.it || c.isOwner) && !c.itOnly },
  { href: "/settings/team", icon: "team", label: "Roles", group: "IT", show: (c) => c.it },
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", group: "IT", show: (c) => c.it },
  { href: "/office/settings", icon: "settings", label: "Institution settings", group: "IT", show: (c) => c.it },
  { href: "/it/email", icon: "announcements", label: "Email", group: "IT", show: (c) => c.it },
  { href: "/office/developer", icon: "briefcase", label: "API keys and webhooks", group: "IT", show: (c) => c.it },
  { href: "/it/issues", icon: "pulse", label: "Issues", group: "IT", show: (c) => c.it || c.isOwner || c.isHead },
  { href: "/it/tickets", icon: "announcements", label: "Tickets to Eternity", group: "IT", show: (c) => c.it || c.isOwner || c.isHead },
];

export const NAV: NavEntry[] = (() => {
  const seen = new Set<string>();
  return [...coreNav, ...navB, ...navC, ...navD, ...navE, ...navLinkD, ...tailNav, ...itNav].filter((e) => !seen.has(e.href) && !!seen.add(e.href))
    .map((e) => ({ ...e, show: (c: Ctx) => !isClosed(c.closed, e.href) && e.show(c) }));   // not when switched off for the institution (1181)
})();
