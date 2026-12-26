import type { NavEntry } from "@/lib/nav/types";
import { seesArea } from "@/lib/context";

// Menu lines for facilities (package E): the register and bookings.
export const nav: NavEntry[] = [
  { href: "/facilities", icon: "institution", label: "Rooms and equipment", group: "Facilities", order: 10, show: (c) => seesArea(c, "facilities") },
];
