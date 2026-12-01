import type { NavEntry } from "@/lib/nav";

// Package D's sidebar lines (this file belongs to package D). nav.ts imports this array.
// A line: { href, icon, label, group, show: (ctx) => boolean }. Groups: see NavGroup in nav.ts.
export const navD: NavEntry[] = [];
