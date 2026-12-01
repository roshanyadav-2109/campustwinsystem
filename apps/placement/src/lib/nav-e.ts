import type { NavEntry } from "@/lib/nav";

// Package E sidebar lines (this file belongs to package E): recruiter portal, training and mock tests, consent, notifications,
// recruiters, developer and privacy. nav.ts imports this array. The database decides what each page shows.
export const navE: NavEntry[] = [
  { href: "/s/tests", icon: "exams", label: "Mock tests", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/training", icon: "classes", label: "Training", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/consent", icon: "access", label: "Sharing and privacy", group: "My placement", show: (c) => c.isStudent },
  { href: "/s/notifications", icon: "announcements", label: "Notifications", group: "My placement", show: (c) => c.isStudent && !c.isOffice },
  { href: "/r", icon: "home", label: "Recruiter home", group: "Recruiter", exact: true, show: (c) => c.isRecruiter },
  { href: "/r/drives", icon: "briefcase", label: "Drives and applicants", group: "Recruiter", show: (c) => c.isRecruiter },
  { href: "/r/jobs", icon: "new", label: "Jobs", group: "Recruiter", show: (c) => c.isRecruiter },
  { href: "/r/offers", icon: "fees", label: "Offers and interns", group: "Recruiter", show: (c) => c.isRecruiter },
  { href: "/r/stats", icon: "overview", label: "Numbers", group: "Recruiter", show: (c) => c.isRecruiter },
  { href: "/r/team", icon: "team", label: "Our team", group: "Recruiter", show: (c) => c.isRecruiter },
  { href: "/r/notifications", icon: "announcements", label: "Notifications", group: "Recruiter", show: (c) => c.isRecruiter && !c.isStudent && !c.isOffice },
  { href: "/office/recruiters", icon: "external", label: "Recruiters", group: "Companies", show: (c) => c.isStaff },
  { href: "/office/training", icon: "classes", label: "Training", group: "Training", show: (c) => c.isOffice },
  { href: "/office/tests", icon: "exams", label: "Mock tests", group: "Training", show: (c) => c.isOffice },
  { href: "/office/notifications", icon: "announcements", label: "Notifications", group: "Organisation", show: (c) => c.isOffice },
  { href: "/office/privacy", icon: "access", label: "Privacy and data", group: "Organisation", show: (c) => c.isHead },
  { href: "/office/developer", icon: "settings", label: "Developer", group: "Organisation", show: (c) => c.isHead },
];
