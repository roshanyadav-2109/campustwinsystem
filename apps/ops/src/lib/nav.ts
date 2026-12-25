import { tabletPathOk } from "@/lib/device-signin";
import type { OpsCtx } from "@/lib/context";
import { NAV_GROUPS, type NavEntry, type NavGroup } from "@/lib/nav/types";
import { AREA_NAV } from "@/lib/nav/index";

export type { NavEntry, NavGroup };

// Package A's own lines; the areas' lines come from lib/nav/<area>.ts through lib/nav/index.ts.
const CORE: NavEntry[] = [
  { href: "/home", icon: "home", label: "Home", group: "Overview", order: 0, exact: true, show: (c) => !c.itOnly },
  // university-level heads (0421 opsg_university_overview; the page explains when it is not for them)
  { href: "/university", icon: "campuses", label: "All campuses", group: "Overview", order: 5, show: (c) => !!c.school.universityId && (c.universityAdmin || c.readAreas.length > 0) },
  // head office group view (0879): only people who may see a trust group's figures
  { href: "/group", icon: "institution", label: "Group", group: "Overview", order: 6, show: (c) => c.trustGroups.length > 0 },
  { href: "/units", icon: "campuses", label: "Units", group: "Administration", order: 10, show: (c) => c.admin || c.writeAreas.length > 0 || c.roles.includes("management") || (!c.readOnly && c.units.some((u) => u.myRole === "head")) },
  { href: "/people", icon: "admins", label: "Heads and staff", group: "Administration", order: 20, show: (c) => c.admin || c.roles.includes("management") },
  // 0424: areas on / off for the institution
  { href: "/settings", icon: "settings", label: "Settings", group: "Administration", order: 40, exact: true, show: (c) => c.admin },
  // 1075: API tokens, request log and webhooks (the IT coordinator counts as an admin)
  { href: "/settings/developer", icon: "external", label: "Developer", group: "Administration", order: 45, show: (c) => c.admin },
  // registered tablets and who may use them (0986)
  { href: "/tablets", icon: "attendance", label: "Tablets", group: "Administration", order: 35, show: (c) => c.admin || c.writeAreas.length > 0 },
  { href: "/audit", icon: "access", label: "Activity", group: "Administration", order: 30, show: (c) => (c.admin && !c.itOnly) || c.readAreas.length > 0 },
  // The institution's IT coordinator (0975): settings and fixes, never data. Machines, units, heads and staff and settings
  // above already show for them (they count as an Operations admin); these are the IT pages.
  { href: "/it", icon: "overview", label: "IT home", group: "IT", order: 0, exact: true, show: (c) => c.it },
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", group: "IT", order: 10, show: (c) => c.it },
  { href: "/settings/campuses", icon: "campuses", label: "Campus links", group: "IT", order: 20, show: (c) => c.it },
  { href: "/it/issues", icon: "alert", label: "Issues", group: "IT", order: 30, show: (c) => c.it },
  { href: "/it/tickets", icon: "classes", label: "Tickets to Eternity", group: "IT", order: 40, show: (c) => c.it },
  { href: "/devices", icon: "settings", label: "My devices", group: "Administration", order: 90, show: () => true },
];

/** The menu for this person, grouped in screen order. */
export function navFor(c: OpsCtx): { group: NavGroup; items: NavEntry[] }[] {
  // a tablet shows only the screens of its own kind
  const all = [...CORE, ...AREA_NAV].filter((n) => n.show(c) && (!c.device || tabletPathOk(c.device.kind, n.href)));
  return NAV_GROUPS.map((group) => ({ group, items: all.filter((n) => n.group === group).sort((a, b) => (a.order ?? 50) - (b.order ?? 50)) }))
    .filter((g) => g.items.length > 0);
}
