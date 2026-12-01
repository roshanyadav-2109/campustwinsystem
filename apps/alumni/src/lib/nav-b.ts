import type { NavEntry } from "@/lib/nav";

// Package B's sidebar lines (this file belongs to package B). nav.ts imports this array.
// A line: { href, icon, label, group, show: (ctx) => boolean }. Groups: see NavGroup in nav.ts.
export const navB: NavEntry[] = [];
