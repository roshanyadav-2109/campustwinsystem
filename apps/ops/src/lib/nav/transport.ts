import type { NavEntry } from "@/lib/nav/types";
import { has, seesArea, writesArea, unitsOf, type OpsCtx } from "@/lib/context";

// Menu lines for transport (owned by package C).
const desk = (c: OpsCtx) => seesArea(c, "transport");
const crew = (c: OpsCtx) => c.modules.transport && has(c, "crew");
// trackers: transport heads, or the head of a route group
const trackers = (c: OpsCtx) => !c.readOnly && c.modules.transport && (c.writeAreas.includes("transport") || unitsOf(c, "route_group").some((u) => u.myRole === "head"));

export const nav: NavEntry[] = [
  { href: "/transport", icon: "transport", label: "Transport", group: "Transport", order: 1, exact: true, show: desk },
  { href: "/transport/live", icon: "pulse", label: "Live buses", group: "Transport", order: 2, show: desk },
  { href: "/transport/routes", icon: "transport", label: "Routes and stops", group: "Transport", order: 3, show: desk },
  { href: "/transport/buses", icon: "briefcase", label: "Buses and crew", group: "Transport", order: 4, show: desk },
  { href: "/transport/riders", icon: "students", label: "Riders", group: "Transport", order: 5, show: desk },
  { href: "/transport/roster", icon: "attendance", label: "Duty roster", group: "Transport", order: 6, show: desk },
  { href: "/transport/records", icon: "alert", label: "Papers, service, fuel", group: "Transport", order: 7, show: desk },
  { href: "/transport/passes", icon: "access", label: "Bus passes", group: "Transport", order: 8, show: desk },
  { href: "/transport/devices", icon: "settings", label: "GPS trackers", group: "Transport", order: 9, show: trackers },
  { href: "/transport/conductor", icon: "transport", label: "Crew console", group: "Transport", order: 10, show: (c) => crew(c) || writesArea(c, "transport") },
  { href: "/transport/check-pass", icon: "access", label: "Check a pass", group: "Transport", order: 11, show: (c) => crew(c) && !desk(c) },
];
