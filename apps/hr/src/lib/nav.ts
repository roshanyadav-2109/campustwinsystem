import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The sidebar. Each phase adds its lines here (and nowhere else): a line shows
// when `show` says so for the signed-in person. Order is the order on screen.
export type NavEntry = { href: string; icon: IconName; label: string; exact?: boolean; show: (c: Ctx) => boolean };

const approver = (c: Ctx) => c.isAdmin || c.isManager;

export const NAV: NavEntry[] = [
  { href: "/home", icon: "home", label: "Home", exact: true, show: () => true },
  { href: "/attendance", icon: "attendance", label: "Attendance", show: (c) => !!c.employeeId },
  { href: "/leave", icon: "briefcase", label: "My leave", exact: true, show: (c) => !!c.employeeId },
  { href: "/approvals", icon: "admins", label: "Approvals", show: approver },
  { href: "/employees", icon: "team", label: "Employees", show: approver },
  { href: "/profile", icon: "staff", label: "My profile", show: (c) => !!c.employeeId },
  { href: "/register", icon: "classes", label: "Attendance register", show: approver },
  { href: "/organisation", icon: "institution", label: "Organisation", show: (c) => c.isAdmin },
  { href: "/leave/policy", icon: "settings", label: "Leave policy", show: (c) => c.isAdmin },
  // Phase 1
  { href: "/letters", icon: "exams", label: "Letters", show: (c) => c.roles.includes("hr_head") || c.roles.includes("hr_exec") },
  // Phase 2
  { href: "/leave/team", icon: "team", label: "Team calendar", show: (c) => !!c.employeeId || approver(c) },
  { href: "/attendance/shifts", icon: "attendance", label: "Shifts and punches", show: (c) => c.isAdmin },
  // Phase 4
  { href: "/statutory", icon: "settings", label: "Statutory", show: (c) => c.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r)) },
  // Phase 0
  { href: "/settings", icon: "access", label: "Settings", show: (c) => c.isAdmin },
  { href: "/console", icon: "pulse", label: "Eternity console", show: (c) => c.billing.platformOwner },
];
