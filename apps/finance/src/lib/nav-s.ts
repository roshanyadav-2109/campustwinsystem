import type { NavEntry } from "@/lib/nav";

// Scholarships (0846) and purchase bills (0850). Fee roles only, and no need for the books to be set up: Finance Basic has both.
const feeRoles = (c: Parameters<NavEntry["show"]>[0]) => c.hasAny(["finance_head", "owner", "accountant", "approver", "auditor", "viewer"]);
export const navS: NavEntry[] = [
  { href: "/scholarships", icon: "library", label: "Scholarships", group: "Fees", show: (c) => c.feesReady && feeRoles(c) },
  { href: "/purchase-bills", icon: "fees", label: "Purchase bills", group: "Money out", show: feeRoles },
];
