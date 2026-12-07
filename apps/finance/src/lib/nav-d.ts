import type { NavEntry } from "@/lib/nav";

// Package D (banking and payments). The screens check roles again; the sidebar only hides what a person cannot open.
const view = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor"]);
export const navD: NavEntry[] = [
  { href: "/bank", icon: "institution", label: "Bank accounts", group: "Banking", exact: true, show: view },
  { href: "/bank/match", icon: "pulse", label: "Match statement", group: "Banking", show: view },
  { href: "/bank/reconcile", icon: "overview", label: "Reconciliation", group: "Banking", show: view },
  { href: "/bank/payments", icon: "sign-out", label: "Payment files", group: "Banking", show: view },
  { href: "/bank/links", icon: "fees", label: "Payment links", group: "Banking", show: (c) => (c.books ? c.setUp : c.feesReady) && c.hasAny(["owner", "finance_head", "accountant", "cashier", "approver", "auditor"]) },   // 0864: Finance Basic too (D13)
];
