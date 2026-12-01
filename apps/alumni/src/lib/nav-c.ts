import type { NavEntry } from "@/lib/nav";

// Package C's sidebar lines (this file belongs to package C). nav.ts imports this array.
// A line: { href, icon, label, group, show: (ctx) => boolean }. Groups: see NavGroup in nav.ts.
export const navC: NavEntry[] = [];
