import type { NavEntry } from "@/lib/nav";

// Package F: fixed assets, budgets, trust groups, import and export. The screens check roles again; the sidebar only hides what a person cannot open.
const view = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]);
const write = (c: { setUp: boolean; books: boolean; feesReady: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant"]);
export const navF: NavEntry[] = [
  { href: "/assets", icon: "library", label: "Fixed assets", group: "Assets and budgets", show: view },
  { href: "/budgets", icon: "overview", label: "Budgets", group: "Assets and budgets", show: view },
  { href: "/groups", icon: "institution", label: "Trust groups", group: "Assets and budgets", show: view },
  { href: "/import", icon: "arrow-down", label: "Import", group: "Organisation", show: write },
  // books: also the year file and all data; books off (Finance Basic): fee receipts to Tally / Zoho Books (0947)
  { href: "/export", icon: "arrow-up", label: "Export", group: "Organisation", show: (c) => (c.setUp && c.books && c.hasAny(["owner", "finance_head", "accountant", "auditor"])) || (c.feesReady && c.hasAny(["owner", "finance_head", "accountant"])) },
];
