import type { NavEntry } from "@/lib/nav/types";
import { seesGate } from "@/lib/frontdesk/scope";

// Menu lines for the gate (owned by package D).
export const nav: NavEntry[] = [
  { href: "/gate", icon: "search", label: "Gate scan", group: "Front desk and gate", order: 5, exact: true, show: seesGate },
  { href: "/gate/log", icon: "attendance", label: "Gate log", group: "Front desk and gate", order: 6, show: seesGate },
  // 0910: biometric / card / face machines of the campus (students; HR's staff machines tied to this campus show too)
  { href: "/machines", icon: "attendance", label: "Attendance machines", group: "Front desk and gate", order: 7, show: (c) => c.admin },
];
