import "server-only";
import { todayIST } from "@/lib/format";

// Reports (package C): period handling and CSV helpers. The figures themselves come from SQL functions (0352).
export type Period = { from: string; to: string; label: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => iso(new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400e3));

export const PERIODS: [string, string][] = [["30d", "Last 30 days"], ["90d", "Last 90 days"], ["month", "This month"], ["fy", "This financial year"], ["custom", "Custom dates"]];

export function resolvePeriod(p: { period?: string; from?: string; to?: string }): Period & { key: string } {
  const today = todayIST();
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const key = PERIODS.some(([k]) => k === p.period) ? p.period! : "30d";
  if (key === "custom" && p.from && p.to && DAY.test(p.from) && DAY.test(p.to) && p.from <= p.to) return { key, from: p.from, to: p.to, label: `${p.from} to ${p.to}` };
  if (key === "90d") return { key, from: addDays(today, -89), to: today, label: "Last 90 days" };
  if (key === "month") return { key, from: today.slice(0, 8) + "01", to: today, label: "This month" };
  if (key === "fy") return { key, from: fyStart(today), to: today, label: "This financial year" };
  return { key: key === "custom" ? "30d" : key, from: addDays(today, -29), to: today, label: "Last 30 days" };
}
export function fyStart(day: string): string {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  return `${m >= 4 ? y : y - 1}-04-01`;
}

// CSV with a leading byte-order mark (so spreadsheets read it as UTF-8) and guarded against formula injection.
export function toCsv(head: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
