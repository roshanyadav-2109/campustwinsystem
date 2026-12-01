import type { NavEntry } from "@/lib/nav";

// Package B's sidebar lines (this file belongs to package B). nav.ts imports this array.
export const navB: NavEntry[] = [
  { href: "/profile/status", icon: "staff", label: "Verification", group: "Network", show: (c) => c.setUp && !c.memberId && !!c.memberStatus && !c.isOffice },
  { href: "/card", icon: "staff", label: "My ID card", group: "Network", show: (c) => c.setUp && !!c.memberId },
  { href: "/office/verification", icon: "access", label: "Verification", group: "Alumni office", show: (c) => c.setUp && c.isStaff },
  { href: "/office/import", icon: "team", label: "Import alumni", group: "Alumni office", show: (c) => c.setUp && c.isOfficeAdmin },
];
