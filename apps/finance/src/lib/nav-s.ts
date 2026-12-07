import type { NavEntry } from "@/lib/nav";

// Scholarships (0846). Fee roles only, and no need for the books to be set up: Finance Basic has scholarships too.
export const navS: NavEntry[] = [
  { href: "/scholarships", icon: "library", label: "Scholarships", group: "Fees", show: (c) => c.hasAny(["finance_head", "owner", "accountant", "approver", "auditor", "viewer"]) },
];
