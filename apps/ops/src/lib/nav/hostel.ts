import type { NavEntry } from "@/lib/nav/types";
import { seesArea } from "@/lib/context";

// Menu lines for hostel (owned by package B). Rooms, passes, roll, desk and complaints are tabs inside /hostel.
export const nav: NavEntry[] = [
  { href: "/hostel", icon: "institution", label: "Hostels", group: "Hostels and mess", order: 10, show: (c) => seesArea(c, "hostel") },
];
