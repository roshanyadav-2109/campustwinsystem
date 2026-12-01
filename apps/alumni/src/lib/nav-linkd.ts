import type { NavEntry } from "@/lib/nav";

// Eternity Desk link (0590, LINK-D): the alumni office's Requests inbox. The page explains when the link is off.
export const navLinkD: NavEntry[] = [
  { href: "/requests", icon: "announcements", label: "Requests", group: "Alumni office", show: (c) => c.setUp && (c.isAdmin || c.role === "editor") },
];
