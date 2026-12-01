import type { NavEntry } from "@/lib/nav/types";

// Eternity Desk link (0590, LINK-D): the campus offices' Requests inbox. The page explains when the link is off.
export const nav: NavEntry[] = [
  { href: "/requests", icon: "announcements", label: "Requests", group: "Administration", order: 25, show: (c) => c.admin || c.writeAreas.length > 0 },
];
