import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";
import { navB } from "@/lib/nav-b";
import { navC } from "@/lib/nav-c";
import { navD } from "@/lib/nav-d";
import { navE } from "@/lib/nav-e";
import { navF } from "@/lib/nav-f";
import { navG } from "@/lib/nav-g";
import { navH } from "@/lib/nav-h";
import { navI } from "@/lib/nav-i";
import { navL } from "@/lib/nav-l";
import { navLinkD } from "@/lib/nav-linkd";
import { navS } from "@/lib/nav-s";
import { navIt } from "@/lib/nav-it";
import { isCashierOnly } from "@/lib/roles";

// The sidebar. Package A owns this file; every other package puts its own lines in src/lib/nav-<pkg>.ts (an array of
// NavEntry, empty until the package adds lines). A line shows when `show` says so for the signed-in person.
// `group` decides the heading; order inside a group is the order here (A's lines first, then B, C, D, E, F).
// The same href listed twice shows once (the first wins), so a package can take over a line A listed.
export type NavGroup = "Money in" | "Money out" | "Books" | "Fees" | "Banking" | "Tax" | "Assets and budgets" | "Reports" | "Organisation" | "IT";
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; exact?: boolean; show: (c: Ctx) => boolean };

export const GROUP_ORDER: NavGroup[] = ["Money in", "Money out", "Books", "Fees", "Banking", "Tax", "Assets and budgets", "Reports", "Organisation", "IT"];

const books = (c: Ctx) => c.setUp && c.books && c.hasAny(["finance_head", "accountant", "approver", "auditor", "viewer"]);

const coreNav: NavEntry[] = [
  { href: "/receipts", icon: "admissions", label: "Receipts", group: "Money in", show: books },
  { href: "/payments", icon: "sign-out", label: "Payments", group: "Money out", show: books },
  { href: "/journal", icon: "classes", label: "Journal entries", group: "Books", show: books },
  { href: "/parties", icon: "team", label: "Customers and vendors", group: "Books", show: books },
  { href: "/accounts", icon: "library", label: "Chart of accounts", group: "Books", show: books },
  { href: "/reports", icon: "overview", label: "Reports", group: "Reports", show: books },
];

// Package A's own lines (approvals, audit trail, settings) come last in their group.
const tailNav: NavEntry[] = [
  { href: "/approvals", icon: "admins", label: "Approvals", group: "Organisation", show: (c) => ((c.setUp && c.books) || c.feesReady) && c.hasAny(["approver", "finance_head", "accountant", "owner"]) },   // fee approvals (refunds, waivers) need it without books too
  { href: "/upgrade", icon: "library", label: "Accounting books", group: "Organisation", show: (c) => !c.books && c.hasAny(["owner", "finance_head"]) },
  { href: "/audit", icon: "access", label: "Audit trail", group: "Organisation", show: (c) => c.hasAny(["owner", "finance_head", "auditor"]) },
  { href: "/gateway-changes", icon: "access", label: "Gateway changes", group: "Organisation", show: (c) => c.hasAny(["owner", "finance_head"]) },
  { href: "/devices", icon: "pulse", label: "My devices", group: "Organisation", show: () => true },
  { href: "/settings", icon: "settings", label: "Settings", group: "Organisation", show: (c) => c.hasAny(["owner", "finance_head"]) },
  { href: "/console", icon: "pulse", label: "Eternity console", group: "Organisation", show: (c) => c.billing.platformOwner },
];

// A cashier with no other role sees only the counter: fees, their own receipts, payment links and their devices.
const CASHIER_MENU = new Set(["/fees", "/fees/collect", "/fees/payers", "/fees/receipts", "/bank/links", "/devices"]);
const cashierLines: NavEntry[] = [
  { href: "/fees/receipts", icon: "admissions", label: "My receipts", group: "Fees", show: (c) => c.feesReady && isCashierOnly(c) },
];

export const NAV: NavEntry[] = (() => {
  const seen = new Set<string>();
  return [...coreNav, ...navB, ...navC, ...cashierLines, ...navD, ...navE, ...navF, ...navG, ...navH, ...navI, ...navLinkD, ...navS, ...navL, ...tailNav, ...navIt]
    .filter((e) => !seen.has(e.href) && !!seen.add(e.href))
    .map((e) => ({ ...e, show: (c: Ctx) => (isCashierOnly(c) && e.group !== "IT" ? CASHIER_MENU.has(e.href) && e.show(c) : e.show(c)) }));
})();

