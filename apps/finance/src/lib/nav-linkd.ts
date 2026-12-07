import type { NavEntry } from "@/lib/nav";

// Eternity Desk link (0590, LINK-D): the accounts office's Requests inbox. The page explains when the link is off.
export const navLinkD: NavEntry[] = [
  { href: "/requests", icon: "announcements", label: "Requests", group: "Organisation", show: (c) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant"]) },
];
