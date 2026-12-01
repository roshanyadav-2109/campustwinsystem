import type { NavEntry } from "@/lib/nav/types";
import { seesArea } from "@/lib/context";

// Menu lines for maintenance (package E). Technicians are staff of a facility zone (Units); "Work orders" also lists their own.
export const nav: NavEntry[] = [
  { href: "/maintenance", icon: "alert", label: "Maintenance", group: "Facilities", order: 20, exact: true, show: (c) => seesArea(c, "facilities") },
  { href: "/maintenance/work", icon: "briefcase", label: "Work orders", group: "Facilities", order: 30, show: (c) => seesArea(c, "facilities") },
  { href: "/maintenance/preventive", icon: "pulse", label: "Preventive", group: "Facilities", order: 40, show: (c) => seesArea(c, "facilities") },
];
