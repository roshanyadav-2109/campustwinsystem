import type { NavEntry } from "@/lib/nav";

// Linked postings (0580-0584): what CampusTwin fees, HR payroll and Operations post into these books, the posting map,
// fee reconciliation, asset drafts and failed postings. Shown when the institution has another Eternity product.
export const navL: NavEntry[] = [
  {
    href: "/linked", icon: "campuses", label: "Linked postings", group: "Organisation",
    show: (c) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]),
  },
];
