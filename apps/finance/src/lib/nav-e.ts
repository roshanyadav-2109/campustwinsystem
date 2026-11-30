import type { NavEntry } from "@/lib/nav";

// Package E (tax: GST, TDS, invoices and bills with tax details). The screens check roles again; the sidebar only hides what a person cannot open.
const view = (c: { setUp: boolean; hasAny: (r: string[]) => boolean }) => c.setUp && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]);
export const navE: NavEntry[] = [
  { href: "/invoices", icon: "exams", label: "Invoices with GST", group: "Money in", show: view },
  { href: "/bills", icon: "fees", label: "Bills with GST and TDS", group: "Money out", show: view },
  { href: "/gst", icon: "overview", label: "GST returns", group: "Tax", show: view },
  { href: "/tds", icon: "pulse", label: "TDS", group: "Tax", show: view },
];
