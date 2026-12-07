import type { NavEntry } from "@/lib/nav";

// Best-of round: recurring documents, GSTR-2B reconciliation, cheque printing. The screens check roles again.
const view = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]);
export const navG: NavEntry[] = [
  { href: "/recurring", icon: "pulse", label: "Recurring documents", group: "Books", show: view },
  { href: "/gst/reconcile", icon: "overview", label: "GSTR-2B reconciliation", group: "Tax", show: view },
  { href: "/bank/cheques", icon: "fees", label: "Cheque printing", group: "Banking", show: (c) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor"]) },
];
