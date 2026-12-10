import type { NavEntry } from "@/lib/nav";

// Package B sidebar lines (this file belongs to package B). nav.ts imports this array.
export const navB: NavEntry[] = [
  { href: "/s/profile", icon: "students", label: "My profile", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/resume", icon: "briefcase", label: "My resumes", group: "My placement", show: (c) => c.isStudent },
  { href: "/office/students", icon: "students", label: "Students", group: "Students", exact: true, show: (c) => c.isStaff || c.isFaculty },
  { href: "/office/students/review", icon: "attendance", label: "Checks and requests", group: "Students", show: (c) => c.isStaff || c.isFaculty },
  { href: "/office/import", icon: "admissions", label: "Import students", group: "Students", show: (c) => c.isStaff },
  // No-dues clearance for leaving students (0945); the campus is linked to this placement cell
  { href: "/office/clearance", icon: "attendance", label: "Clearance", group: "Students", show: (c) => c.isStaff },
];
