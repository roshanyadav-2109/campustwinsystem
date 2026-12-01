import type { NavEntry } from "@/lib/nav/types";
import { seesArea } from "@/lib/context";

// Menu lines for assets (package E): the asset register with warranty and AMC.
export const nav: NavEntry[] = [
  { href: "/assets", icon: "info", label: "Assets", group: "Facilities", order: 50, show: (c) => seesArea(c, "assets") || seesArea(c, "facilities") },
];
