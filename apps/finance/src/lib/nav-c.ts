import type { NavEntry } from "@/lib/nav";

// Package C (fees). The screens check the fee role themselves; the sidebar only hides what a person cannot open.
const fees = (c: { setUp: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.hasAny(["owner", "finance_head", "accountant", "cashier", "approver", "auditor", "viewer"]);
export const navC: NavEntry[] = [
  { href: "/fees", icon: "fees", label: "Fees", group: "Fees", exact: true, show: fees },
  { href: "/fees/collect", icon: "admissions", label: "Collect fees", group: "Fees", show: (c) => c.setUp && c.hasAny(["owner", "finance_head", "accountant", "cashier"]) },
  { href: "/fees/payers", icon: "students", label: "Payers", group: "Fees", show: fees },
  { href: "/fees/defaulters", icon: "overview", label: "Defaulters", group: "Fees", show: (c) => c.setUp && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]) },
];
