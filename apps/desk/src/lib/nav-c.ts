import type { NavEntry } from "@/lib/nav";

// Package C's sidebar lines (this file belongs to package C). nav.ts imports this array.
export const navC: NavEntry[] = [
  { href: "/notifications", icon: "pulse", label: "Notifications", group: "Requests", show: (c) => c.setUp && c.hasAny(["owner", "desk_admin", "team_lead", "agent"]) },
  { href: "/settings/sla", icon: "settings", label: "Service levels", group: "Organisation", show: (c) => c.setUp && (c.isAdmin || c.isOwner) },
];
