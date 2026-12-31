import { isClosed } from "@/lib/closed";
import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";
import { navB } from "@/lib/nav-b";
import { navC } from "@/lib/nav-c";
import { navD } from "@/lib/nav-d";
import { navE } from "@/lib/nav-e";
import { navLinkD } from "@/lib/nav-linkd";

// The sidebar. Package A owns this file; every other package puts its own lines in src/lib/nav-<pkg>.ts (an array of
// NavEntry, empty until the package adds lines). A line shows when `show` says so for the signed-in person.
// `group` decides the heading; order inside a group is the order here (A's lines first, then B, C, D, E, then A's tail).
// The same href listed twice shows once (the first wins), so a package can take over a line A listed.
export type NavGroup = "Network" | "Community" | "Giving" | "Alumni office" | "Reports" | "Organisation" | "IT";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["Network", "Community", "Giving", "Alumni office", "Reports", "Organisation", "IT"];

// Alumni (verified) and the office. The database decides what each page shows; these are only the links.
const alumnus = (c: Ctx) => c.setUp && !!c.memberId;
const office = (c: Ctx) => c.setUp && c.isOffice;

const coreNav: NavEntry[] = [
  { href: "/directory", icon: "students", label: "Directory", group: "Network", show: (c) => c.setUp && (c.isOffice || !!c.memberId) },
  { href: "/events", icon: "attendance", label: "Events", group: "Community", show: (c) => c.setUp && (c.isOffice || !!c.memberId) },
  { href: "/jobs", icon: "briefcase", label: "Jobs", group: "Community", show: (c) => c.setUp && (c.isOffice || !!c.memberId) },
  { href: "/news", icon: "announcements", label: "News", group: "Community", show: (c) => c.setUp && (c.isOffice || !!c.memberId) },
  { href: "/giving", icon: "fees", label: "Giving", group: "Giving", show: (c) => c.setUp && (c.isOffice || !!c.memberId) },
  { href: "/profile", icon: "staff", label: "My profile", group: "Network", show: alumnus },
  { href: "/office/alumni", icon: "team", label: "Alumni records", group: "Alumni office", show: (c) => c.setUp && c.isStaff },
  { href: "/office/donations", icon: "exams", label: "Donations", group: "Alumni office", show: (c) => c.setUp && (c.isStaff || c.hasAny(["finance", "owner"])) },
  { href: "/office/reports", icon: "overview", label: "Reports", group: "Reports", show: office },
  // Head office group view (0898): only people who may see a trust group's figures
  { href: "/group", icon: "campuses", label: "Group", group: "Reports", show: (c) => c.groups.length > 0 },
];

// Package A's own lines (settings, team, access log, devices, console) come last in their group.
const tailNav: NavEntry[] = [
  { href: "/office/settings", icon: "settings", label: "Settings", group: "Organisation", show: (c) => c.setUp && (c.isAdmin || c.isOwner) },
  { href: "/settings/team", icon: "access", label: "Team and roles", group: "Organisation", show: (c) => c.setUp && (c.isOwner || c.isOfficeAdmin) },
  { href: "/settings/audit", icon: "access", label: "Audit trail", group: "Organisation", show: (c) => c.setUp && (c.isOwner || c.isOfficeAdmin) },
  { href: "/settings/access-log", icon: "access", label: "Access log", group: "Organisation", show: (c) => c.setUp && (c.isOwner || c.isOfficeAdmin) },
  { href: "/settings/billing", icon: "fees", label: "Billing", group: "Organisation", show: (c) => c.setUp && (c.isOwner || c.isOfficeAdmin) },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
  { href: "/console", icon: "pulse", label: "Eternity console", group: "Organisation", show: (c) => c.billing.platformOwner },
];

// The IT coordinator (0977): settings and fixes, never alumni records or money. Someone who also has a real role sees these
// under their normal menu; lines they already have elsewhere show once. Issues and tickets to Eternity also open for the owner.
const itNav: NavEntry[] = [
  { href: "/it", icon: "settings", label: "IT home", group: "IT", exact: true, show: (c) => (c.it || c.isOwner) && !c.itOnly },
  { href: "/settings/team", icon: "team", label: "Roles", group: "IT", show: (c) => c.it },
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", group: "IT", show: (c) => c.it },
  { href: "/it/settings", icon: "settings", label: "Name and calendar", group: "IT", show: (c) => c.it && c.setUp },
  { href: "/office/developer", icon: "briefcase", label: "API keys and webhooks", group: "IT", show: (c) => c.it && c.setUp },
  { href: "/it/issues", icon: "pulse", label: "Issues", group: "IT", show: (c) => c.it || c.isOwner },
  { href: "/it/tickets", icon: "announcements", label: "Tickets to Eternity", group: "IT", show: (c) => c.it || c.isOwner },
];

export const NAV: NavEntry[] = (() => {
  const seen = new Set<string>();
  return [...coreNav, ...navB, ...navC, ...navD, ...navE, ...navLinkD, ...tailNav, ...itNav].filter((e) => !seen.has(e.href) && !!seen.add(e.href))
    .map((e) => ({ ...e, show: (c: Ctx) => !isClosed(c.closed, e.href) && e.show(c) }));   // not when switched off for the institution (1181)
})();
