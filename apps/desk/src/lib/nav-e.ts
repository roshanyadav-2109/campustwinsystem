import type { NavEntry } from "@/lib/nav";

// Package E's sidebar lines (this file belongs to package E): ticket import, and the developer page for keys and webhooks.
const admin = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isOwner || c.isDeskAdmin || c.isAdmin);

export const navE: NavEntry[] = [
  { href: "/import", icon: "arrow-up", label: "Import tickets", group: "Requests", show: admin },
  { href: "/settings/developer", icon: "briefcase", label: "Developer (API, webhooks)", group: "Organisation", show: admin },
];
