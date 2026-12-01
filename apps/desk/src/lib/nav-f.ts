import type { NavEntry } from "@/lib/nav";

// Package F's sidebar lines (this file belongs to package F): the mail review list and the email settings.
const worker = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.canWork;
const admin = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isOwner || c.isDeskAdmin || c.isAdmin);

export const navF: NavEntry[] = [
  { href: "/mail", icon: "announcements", label: "Mail review", group: "Requests", show: worker },
  { href: "/settings/email", icon: "settings", label: "Email (addresses, sending)", group: "Organisation", show: admin },
];
