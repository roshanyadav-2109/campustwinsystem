import type { NavEntry } from "@/lib/nav/types";
import { seesArea } from "@/lib/context";

// Menu lines for mess (owned by package B). Menu, meals, counts, members, sick meals, stock and bills are tabs inside /mess.
export const nav: NavEntry[] = [
  { href: "/mess", icon: "attendance", label: "Mess", group: "Hostels and mess", order: 20, show: (c) => seesArea(c, "mess") },
];
