import type { NavEntry } from "@/lib/nav";

// Package C sidebar lines (this file belongs to package C): companies, jobs, drives, calendar, applications; the student's drives.
// The database decides what each page shows; these only hide lines a person cannot use.
export const navC: NavEntry[] = [
  { href: "/s/drives", icon: "briefcase", label: "Drives and jobs", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/applications", icon: "attendance", label: "My applications", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/experiences", icon: "announcements", label: "Interview experiences", group: "My placement", show: (c) => c.isStudent },
  { href: "/office/companies", icon: "institution", label: "Companies", group: "Companies", show: (c) => c.isOffice },
  { href: "/office/jobs", icon: "briefcase", label: "Jobs and internships", group: "Drives", show: (c) => c.isOffice },
  { href: "/office/drives", icon: "campuses", label: "Drives", group: "Drives", show: (c) => c.isOffice },
  { href: "/office/calendar", icon: "attendance", label: "Calendar", group: "Drives", show: (c) => c.isOffice },
  { href: "/office/applications", icon: "admissions", label: "Applications", group: "Drives", show: (c) => c.isStaff || c.isFaculty },
  { href: "/office/experiences", icon: "announcements", label: "Interview experiences", group: "Drives", show: (c) => c.isOffice },
];
