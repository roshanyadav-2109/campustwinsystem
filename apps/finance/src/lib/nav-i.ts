import type { NavEntry } from "@/lib/nav";

// Tally-depth screens (0343): interest on overdue, post-dated cheques, memo and optional vouchers, foreign currency, cost categories.
const writer = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]);
export const navI: NavEntry[] = [
  { href: "/interest", icon: "fees", label: "Interest on overdue", group: "Books", show: writer },
  { href: "/pdc", icon: "fees", label: "Post-dated cheques", group: "Banking", show: writer },
  { href: "/memo", icon: "classes", label: "Memo and optional", group: "Books", show: writer },
  { href: "/forex", icon: "library", label: "Foreign currency", group: "Books", show: writer },
  { href: "/cost-categories", icon: "library", label: "Cost categories", group: "Books", show: writer },
];
