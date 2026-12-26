import type { NavEntry } from "@/lib/nav";

// Package D's sidebar lines (this file belongs to package D). nav.ts imports this array.
export const navD: NavEntry[] = [
  { href: "/cases", icon: "access", label: "Cases", group: "Cases", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent", "committee_member", "ombudsperson", "viewer"]) },
  { href: "/committees", icon: "access", label: "Committees", group: "Cases", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent", "committee_member", "ombudsperson", "viewer"]) },
  // committee meetings (1090): each person sees only the meetings of their committees
  { href: "/meetings", icon: "attendance", label: "Meetings", group: "Cases", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent", "committee_member", "ombudsperson", "viewer"]) },
  { href: "/settings/statutory", icon: "settings", label: "Statutory workflows", group: "Organisation", show: (c) => c.setUp && (c.isAdmin || c.isOwner) },
  { href: "/settings/committees", icon: "settings", label: "Committee setup", group: "Organisation", show: (c) => c.setUp && (c.isAdmin || c.isOwner) },
  // student and parent grievances from CampusTwin (0905)
  { href: "/settings/grievances", icon: "settings", label: "Grievances", group: "Organisation", show: (c) => c.setUp && (c.isAdmin || c.isOwner) },
];
