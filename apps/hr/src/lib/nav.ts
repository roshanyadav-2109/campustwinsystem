import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The sidebar. Each phase adds its lines here (and nowhere else): a line shows
// when `show` says so for the signed-in person. Order is the order on screen.
export type NavEntry = { href: string; icon: IconName; label: string; exact?: boolean; show: (c: Ctx) => boolean };

const approver = (c: Ctx) => c.isAdmin || c.isManager;
const hrEditor = (c: Ctx) => c.roles.includes("hr_head") || c.roles.includes("hr_exec");

export const NAV: NavEntry[] = [
  { href: "/home", icon: "home", label: "Home", exact: true, show: (c) => !c.itOnly },
  { href: "/chat", icon: "guardians", label: "Chat", show: (c) => !c.itOnly },
  { href: "/attendance", icon: "attendance", label: "Attendance", show: (c) => !!c.employeeId },
  { href: "/leave", icon: "briefcase", label: "My leave", exact: true, show: (c) => !!c.employeeId },
  { href: "/approvals", icon: "admins", label: "Approvals", show: (c) => approver(c) || c.canDecide },
  { href: "/employees", icon: "team", label: "Employees", show: approver },
  { href: "/profile", icon: "staff", label: "My profile", show: (c) => !!c.employeeId },
  { href: "/register", icon: "classes", label: "Attendance register", show: approver },
  { href: "/organisation", icon: "institution", label: "Organisation", show: (c) => c.isAdmin },
  { href: "/leave/policy", icon: "settings", label: "Leave policy", show: (c) => c.isAdmin },
  // Phase 1
  { href: "/letters", icon: "exams", label: "Letters", show: (c) => c.roles.includes("hr_head") || c.roles.includes("hr_exec") },
  // Phase 2
  { href: "/leave/team", icon: "team", label: "Team calendar", show: (c) => !!c.employeeId || approver(c) },
  { href: "/leave/calendar", icon: "briefcase", label: "Calendar sync", show: (c) => !!c.employeeId || approver(c) },
  { href: "/attendance/shifts", icon: "attendance", label: "Shifts and punches", show: (c) => c.isAdmin },
  // Phase 3
  { href: "/payroll", icon: "classes", label: "Payroll", show: (c) => c.canSeePay || c.isOwner },
  { href: "/payslips", icon: "exams", label: "My payslips", show: (c) => !!c.employeeId },
  // 0934: exam duty pay (duties come from CampusTwin's exam cell)
  { href: "/payroll/exam-pay", icon: "exams", label: "Exam duty pay", show: (c) => c.examPay && c.canSeePay },
  { href: "/exam-pay", icon: "exams", label: "Exam duties and pay", show: (c) => c.examPay && !!c.employeeId },
  // Phase 4
  { href: "/payroll/accounting", icon: "fees", label: "Accounting link", show: (c) => c.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r)) },
  { href: "/statutory", icon: "settings", label: "Statutory", show: (c) => c.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r)) },
  // Phase 5
  { href: "/claims", icon: "fees", label: "Claims", show: (c) => !!c.employeeId || approver(c) || c.canSeePay },
  { href: "/loans", icon: "briefcase", label: "Loans and advances", show: (c) => !!c.employeeId || c.canSeePay },
  { href: "/exits", icon: "admissions", label: "Exits", show: (c) => !!c.employeeId || hrEditor(c) || c.canSeePay },
  { href: "/declaration", icon: "exams", label: "Tax declaration", show: (c) => !!c.employeeId || c.roles.includes("payroll") || c.roles.includes("hr_head") },
  { href: "/statutory/options", icon: "settings", label: "Statutory options", show: (c) => c.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r)) },
  { href: "/statutory/challans", icon: "fees", label: "Challans and Form 138", show: (c) => c.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r)) },
  // Phase 6
  { href: "/recruitment", icon: "admissions", label: "Recruitment", show: (c) => hrEditor(c) || c.isManager },
  { href: "/interviews", icon: "classes", label: "My interviews", show: (c) => !!c.employeeId },
  { href: "/jobs", icon: "admissions", label: "Internal jobs", show: (c) => !!c.employeeId },
  { href: "/onboarding", icon: "new", label: "Onboarding", show: (c) => hrEditor(c) || !!c.employeeId },
  { href: "/policies", icon: "info", label: "Staff policies", show: (c) => hrEditor(c) || !!c.employeeId },
  { href: "/probation", icon: "staff", label: "Probation", show: (c) => hrEditor(c) || (c.isManager && !!c.employeeId) },
  { href: "/appraisal", icon: "pulse", label: "Appraisal", show: (c) => hrEditor(c) || !!c.employeeId },
  { href: "/promotion", icon: "students", label: "Promotion files", show: (c) => hrEditor(c) || !!c.employeeId },
  { href: "/training", icon: "library", label: "Training", show: (c) => hrEditor(c) || !!c.employeeId },
  // Leftovers
  { href: "/documents/expiring", icon: "exams", label: "Expiring documents", show: hrEditor },
  // Phase 8
  { href: "/opening", icon: "classes", label: "Opening balances", show: (c) => c.roles.includes("payroll") || c.roles.includes("hr_head") || c.roles.includes("hr_exec") },
  { href: "/archive", icon: "exams", label: "Earlier payslips", show: (c) => c.canSeePay },
  // Phase 7
  { href: "/reports", icon: "overview", label: "Reports", show: (c) => hrEditor(c) || c.canSeePay || c.isOwner },
  // Head office group view (0877): only people who may see a trust group's figures
  { href: "/group", icon: "campuses", label: "Group", show: (c) => c.groups.length > 0 },
  // Eternity Desk link (0590): the office's Requests inbox and everyone's own requests; the pages explain when the link is off
  { href: "/requests", icon: "announcements", label: "Requests", show: (c) => c.isAdmin },
  { href: "/my-requests", icon: "exams", label: "My requests", show: (c) => !!c.employeeId },
  { href: "/notifications", icon: "announcements", label: "Notifications", show: (c) => !c.itOnly },
  { href: "/help", icon: "info", label: "Help", show: (c) => !c.itOnly },
  // Phase 0
  { href: "/settings", icon: "access", label: "Settings", show: (c) => c.isAdmin },
  { href: "/console", icon: "pulse", label: "Eternity console", show: (c) => c.billing.platformOwner },
  // The institution's IT coordinator (0974): settings and fixes, never data. Alone, they see only these lines.
  { href: "/it", icon: "overview", label: "IT home", exact: true, show: (c) => c.it },
  { href: "/settings/roles", icon: "team", label: "Roles", show: (c) => c.it && !c.isAdmin },
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", show: (c) => c.it },
  { href: "/settings/developer", icon: "settings", label: "API keys and webhooks", show: (c) => c.it && !c.isOwner && !c.isHrHead },
  { href: "/it/machines", icon: "attendance", label: "Attendance machines", show: (c) => c.it },
  { href: "/settings/campuses", icon: "campuses", label: "Campus links", show: (c) => c.it && !c.isAdmin },
  { href: "/it/issues", icon: "alert", label: "Issues", show: (c) => c.it || c.isOwner },
  { href: "/it/tickets", icon: "classes", label: "Tickets to Eternity", show: (c) => c.it || c.isOwner },
];
