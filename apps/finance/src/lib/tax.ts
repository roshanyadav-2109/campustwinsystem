import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";

// Package E (GST and TDS). Reads go through the loose client so this package does not wait for database.types.ts to be regenerated.
export const CATEGORIES = [
  ["taxable", "Taxable"], ["exempt", "Exempt (for example school or college fees)"], ["nil_rated", "Nil-rated"], ["non_gst", "Not under GST"],
] as const;
export const INVOICE_TYPES = [
  ["regular", "Regular"], ["sez_with_payment", "SEZ, tax paid"], ["sez_without_payment", "SEZ, without tax (LUT)"], ["deemed_export", "Deemed export"],
  ["export_with_payment", "Export, tax paid"], ["export_without_payment", "Export, without tax (LUT)"],
] as const;
export const DEDUCTOR_TYPES = [
  ["T", "Association of persons (trust)"], ["K", "Company"], ["M", "Branch or division of a company"], ["F", "Firm"], ["P", "Association of persons"],
  ["J", "Artificial juridical person"], ["B", "Body of individuals"], ["Q", "Individual or HUF"], ["S", "State Government"], ["A", "Central Government"],
  ["D", "Statutory body (Central Government)"], ["E", "Statutory body (State Government)"], ["G", "Autonomous body (Central Government)"],
  ["H", "Autonomous body (State Government)"], ["L", "Local authority (Central Government)"], ["N", "Local authority (State Government)"],
] as const;
export const QUARTER_LABEL = ["", "Q1 April to June", "Q2 July to September", "Q3 October to December", "Q4 January to March"] as const;

export type TaxRate = { rate: number; valid_from: string; valid_to: string | null };
export type TdsSection = {
  section_code: string; name: string; new_section: string; old_section: string | null; rate: number; rate_no_pan: number;
  threshold_single: number | null; threshold_year: number | null; verified: boolean;
};

// 'YYYY-MM' of the month before today (the usual return period) and a list of recent months.
export function periodChoices(): { current: string; list: string[] } {
  const t = todayIST();
  let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const list: string[] = [];
  for (let i = 0; i < 24; i++) { list.push(`${y}-${String(m).padStart(2, "0")}`); m--; if (m === 0) { m = 12; y--; } }
  return { current: list[1], list };
}
export const periodLabel = (p: string) => new Date(p + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const validPeriod = (p: string | undefined | null): p is string => !!p && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

// Tax year (the year the financial year starts) and quarter of today.
export function tyNow(): { ty: number; q: number } {
  const t = todayIST(); const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  return { ty: m >= 4 ? y : y - 1, q: m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 ? 3 : 4 };
}
export const tyLabel = (ty: number) => `${ty}-${String((ty + 1) % 100).padStart(2, "0")}`;

export async function taxProfile(ctx: Ctx) {
  const { data } = await loose(ctx.db).from("tax_profile").select("*").eq("org_id", ctx.org.id).maybeSingle();
  return (data ?? null) as Record<string, string | number | null> | null;
}

export async function einvoice(ctx: Ctx) {
  const { data } = await loose(ctx.db).rpc("einvoice_status", { p_org: ctx.org.id, p_date: null });
  return (data ?? null) as { required: boolean; threshold: number | null; highest_turnover: number | null } | null;
}
