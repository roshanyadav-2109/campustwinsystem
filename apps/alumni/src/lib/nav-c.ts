import type { NavEntry } from "@/lib/nav";

// Package C's sidebar lines (this file belongs to package C). nav.ts imports this array.
const member = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isOffice || !!c.memberId);
const office = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.isOffice;
const admin = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.isOffice && c.hasAny(["owner", "office_admin", "chapter_admin"]);
const moderate = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.isOffice && c.hasAny(["owner", "office_admin", "moderator"]);

export const navC: NavEntry[] = [
  { href: "/chapters", icon: "campuses", label: "Groups", group: "Community", show: member },
  { href: "/mentoring", icon: "guardians", label: "Mentoring", group: "Community", show: member },
  { href: "/business", icon: "institution", label: "Business connect", group: "Community", show: member },
  { href: "/yearbook", icon: "library", label: "Yearbook", group: "Community", show: member },
  { href: "/office/events", icon: "attendance", label: "Manage events", group: "Alumni office", show: admin },
  { href: "/office/checkin", icon: "access", label: "Event check-in", group: "Alumni office", show: admin },
  { href: "/office/chapters", icon: "campuses", label: "Manage groups", group: "Alumni office", show: office },
  { href: "/office/jobs", icon: "briefcase", label: "Job posts", group: "Alumni office", show: moderate },
  { href: "/office/business", icon: "institution", label: "Business approvals", group: "Alumni office", show: moderate },
  { href: "/office/mentoring", icon: "guardians", label: "Mentoring programme", group: "Alumni office", show: office },
  { href: "/office/help", icon: "staff", label: "Offers of help", group: "Alumni office", show: (c) => c.setUp && c.isOfficeAdmin },
  { href: "/office/current", icon: "attendance", label: "Out of date records", group: "Alumni office", show: (c) => c.setUp && c.isOfficeAdmin },
];
