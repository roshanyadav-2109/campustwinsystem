import type { NavEntry } from "@/lib/nav";

// Package E's sidebar lines (engagement, reports and privacy). nav.ts imports this array. The database decides what each page shows.
type C = Parameters<NavEntry["show"]>[0];
const member = (c: C) => c.setUp && !!c.memberId;
const modOrOffice = (c: C) => c.setUp && (c.isOfficeAdmin || c.hasAny(["moderator"]));
const admin = (c: C) => c.setUp && c.isOfficeAdmin;
const adminOrChapter = (c: C) => c.setUp && (c.isOfficeAdmin || c.hasAny(["chapter_admin"]));

export const navE: NavEntry[] = [
  { href: "/notifications", icon: "announcements", label: "Notifications", group: "Network", show: member },
  { href: "/messages", icon: "students", label: "Messages", group: "Network", show: member },
  { href: "/privacy", icon: "access", label: "My privacy", group: "Network", show: member },
  { href: "/surveys", icon: "exams", label: "Surveys", group: "Community", show: member },
  { href: "/elections", icon: "admins", label: "Elections", group: "Community", show: (c) => c.setUp && (!!c.memberId || c.isOffice) },
  { href: "/committee", icon: "team", label: "Committee", group: "Community", show: (c) => c.setUp && (!!c.memberId || c.isOffice) },
  { href: "/office/newsletter", icon: "announcements", label: "Newsletter", group: "Alumni office", show: admin },
  { href: "/office/surveys", icon: "exams", label: "Surveys", group: "Alumni office", show: (c) => c.setUp && c.isOffice },
  { href: "/office/moderation", icon: "alert", label: "Moderation", group: "Alumni office", show: modOrOffice },
  { href: "/office/elections", icon: "admins", label: "Run elections", group: "Alumni office", show: adminOrChapter },
  { href: "/office/committee", icon: "team", label: "Manage committee", group: "Alumni office", show: adminOrChapter },
  { href: "/office/engagement", icon: "pulse", label: "Engagement", group: "Reports", show: (c) => c.setUp && c.isOffice },
  { href: "/office/privacy", icon: "access", label: "Privacy and data", group: "Organisation", show: admin },
  { href: "/office/developer", icon: "settings", label: "Developer", group: "Organisation", show: admin },
];
