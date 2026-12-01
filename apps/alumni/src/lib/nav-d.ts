import type { NavEntry } from "@/lib/nav";

// Package D's sidebar lines (giving). nav.ts imports this array. The database decides what each page shows.
const money = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isFinance || c.billing.platformOwner);
const givingOffice = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isFinance || c.isOfficeAdmin || c.isOwner || c.billing.platformOwner);

export const navD: NavEntry[] = [
  { href: "/giving/membership", icon: "staff", label: "Association membership", group: "Giving", show: (c) => c.setUp && !!c.memberId },
  { href: "/office/donations", icon: "exams", label: "Donations", group: "Alumni office", show: givingOffice },
  { href: "/office/campaigns", icon: "announcements", label: "Campaigns", group: "Alumni office", show: givingOffice },
  { href: "/office/pledges", icon: "attendance", label: "Pledges", group: "Alumni office", show: givingOffice },
  { href: "/office/membership", icon: "team", label: "Membership dues", group: "Alumni office", show: givingOffice },
  { href: "/office/reconcile", icon: "overview", label: "Reconcile payments", group: "Alumni office", show: money },
  { href: "/office/gateway", icon: "settings", label: "Payments", group: "Alumni office", show: money },
];
