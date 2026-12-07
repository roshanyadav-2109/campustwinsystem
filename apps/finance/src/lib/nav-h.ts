import type { NavEntry } from "@/lib/nav";

// Last round: voucher import from Busy, Marg and Zoho Books, fee reminders and concession approvals. The screens check roles again.
const writer = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant"]);
const feeView = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.feesReady && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]);
export const navH: NavEntry[] = [
  { href: "/import/vouchers", icon: "classes", label: "Import vouchers", group: "Books", show: writer },
  { href: "/fees/reminders", icon: "fees", label: "Fee reminders", group: "Fees", show: feeView },
  { href: "/fees/concession-approvals", icon: "fees", label: "Concession approvals", group: "Fees", show: feeView },
];
