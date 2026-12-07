import type { NavEntry } from "@/lib/nav";

// Package B's sidebar lines (this file belongs to package B).
const books = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.books && c.hasAny(["finance_head", "owner", "accountant", "approver", "auditor", "viewer"]);
const writer = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.books && c.hasAny(["finance_head", "owner", "accountant"]);
const head = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && c.books && c.hasAny(["finance_head", "owner"]);

export const navB: NavEntry[] = [
  { href: "/contra", icon: "fees", label: "Contra", group: "Books", show: writer },
  { href: "/notes", icon: "exams", label: "Credit and debit notes", group: "Books", show: books },
  { href: "/cost-centres", icon: "classes", label: "Cost centres", group: "Books", show: books },
  { href: "/funds", icon: "library", label: "Funds", group: "Books", show: books },
  { href: "/opening", icon: "overview", label: "Opening balances", group: "Books", show: head },
  { href: "/year-close", icon: "settings", label: "Periods and year close", group: "Books", show: head },
];
