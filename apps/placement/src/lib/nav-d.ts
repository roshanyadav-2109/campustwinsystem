import type { NavEntry } from "@/lib/nav";

// Package D sidebar lines (this file belongs to package D): offers, internships, placement policy, reports; the student's offers.
// The database decides what each page shows; these only hide lines a person cannot use.
export const navD: NavEntry[] = [
  { href: "/s/offers", icon: "briefcase", label: "My offers", group: "My placement", show: (c) => c.isStudent },
  { href: "/office/offers", icon: "briefcase", label: "Offers", group: "Offers", show: (c) => c.isStaff || c.isFaculty },
  { href: "/office/internships", icon: "staff", label: "Internships", group: "Offers", show: (c) => c.isStaff || c.isFaculty },
  { href: "/office/policy", icon: "access", label: "Placement policy", group: "Offers", show: (c) => c.isOffice },
  { href: "/office/reports", icon: "overview", label: "Placement reports", group: "Reports", show: (c) => c.isOffice },
];
