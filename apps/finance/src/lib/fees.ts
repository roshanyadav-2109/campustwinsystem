import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireFeature, type Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Package C (fees). Fee tables and functions are read through the loose client until database.types.ts is regenerated.
export type FeeCaps = { read: boolean; all: boolean; setup: boolean; collect: boolean; approve: boolean };
export type FeeSettings = {
  org_id: string; receipt_title: string | null; receipt_footer: string | null; reg_text: string | null;
  fine_account: number | null; concession_account: number | null; default_cash_account: number | null; default_bank_account: number | null;
  fines_nightly?: boolean | null;
} | null;
export type FeeCtx = Ctx & { caps: FeeCaps; fs: FeeSettings };

export const MODES: [string, string][] = [
  ["cash", "Cash"], ["cheque", "Cheque"], ["dd", "Demand draft"], ["upi", "UPI"], ["neft", "Bank transfer (NEFT, RTGS, IMPS)"], ["card", "Card"], ["gateway", "Online gateway reference"],
  ["loan", "Education loan (paid by the lender)"],
];
export const MODE_LABEL: Record<string, string> = Object.fromEntries(MODES);
export const HEAD_KINDS: [string, string][] = [["fee", "Fee"], ["deposit", "Refundable deposit"], ["fine", "Fine"], ["charge", "Other charge"]];

// Signed-in person's context for the fee screens; sends people without a fee role home.
// The layout and the page both ask; one set of database calls per request serves both.
const feeBase = cache(async (): Promise<FeeCtx> => {
  const ctx = await requireFeature("fees");
  const l = loose(ctx.db);
  const [{ data: caps }, { data: fs }] = await Promise.all([
    l.rpc("fee_caps", { p_org: ctx.org.id }),
    l.from("fee_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  return { ...ctx, caps: (caps ?? {}) as FeeCaps, fs: (fs ?? null) as FeeSettings };
});
export async function feeCtx(need: keyof FeeCaps = "read"): Promise<FeeCtx> {
  const c = await feeBase();
  if (!c.caps[need]) redirect("/home");
  return c;
}

// 0862: the CampusTwin campuses whose fees these books keep, with their academic years, classes and sections. Colleges and
// universities call a class a batch (programme and year) and a section a division; schools keep class and section.
export type CampusYear = { id: number; name: string; fy: string; start: string; end: string; current: boolean; semesters: { kind: string; starts_on: string; ends_on: string }[] };
export type CampusClass = { id: number; name: string; level: number; programme: string | null; year_no: number | null };
export type Campus = { id: number; name: string; higher_ed: boolean; years: CampusYear[]; classes: CampusClass[]; sections: { id: number; class_id: number; name: string }[] };
export const campusCatalog = cache(async (orgId: string): Promise<Campus[]> => {
  const c = await feeBase();
  const { data } = await loose(c.db).rpc("fee_campus_catalog", { p_org: orgId });
  return (data ?? []) as Campus[];
});
// 0863: which edition features these books show (fee letters and refund policies: colleges, universities, Finance-only books).
export type FeeEdition = { campuses: number; higher_ed: boolean; school: boolean };
export const feeEdition = cache(async (orgId: string): Promise<FeeEdition> => {
  const c = await feeBase();
  const { data } = await loose(c.db).rpc("fee_edition", { p_org: orgId });
  return (data ?? { campuses: 0, higher_ed: false, school: false }) as FeeEdition;
});
export const classWord = (higherEd: boolean) => (higherEd ? "Batch" : "Class");
export const sectionWord = (higherEd: boolean) => (higherEd ? "Division" : "Section");
// Education loans and sibling concessions are fitted to the edition: loans for colleges and universities (and Finance-only books),
// sibling concessions for schools (and Finance-only books).
export const loanAllowed = (cs: Campus[]) => cs.length === 0 || cs.some((c) => c.higher_ed);
export const siblingAllowed = (cs: Campus[]) => cs.length === 0 || cs.some((c) => !c.higher_ed);
export const yearOf = (cs: Campus[], campusId: number | null, yearId: number | null) => {
  const c = cs.find((x) => x.id === campusId);
  return c?.years.find((y) => y.id === yearId) ?? null;
};
// The concession value as people read it.
export function ruleValue(r: { pct: number | null; flat: number | null; per_year?: number | null }, heads: string): string {
  const fmt = (v: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(v);
  if (r.pct != null) return `${fmt(Number(r.pct))}%${heads ? ` of ${heads}` : ""}`;
  if (r.per_year != null) return `${fmt(Number(r.per_year))} a year${heads ? ` off ${heads}` : ""}`;
  return `${fmt(Number(r.flat))} per instalment${heads ? ` off ${heads}` : ""}`;
}

// Whole rupees and paise in words, Indian style: "Rupees Twelve Thousand Three Hundred and Fifty Paise Fifty Only".
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? " " + ONES[r % 10] : "");
  return [h ? ONES[h] + " Hundred" : "", h && rest ? "and" : "", rest].filter(Boolean).join(" ");
}
export function inWords(v: number): string {
  const rupees = Math.floor(v + 1e-9), paise = Math.round((v - rupees) * 100);
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7), lakh = Math.floor((rupees % 1e7) / 1e5), thou = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1000;
  if (crore) parts.push(below1000(crore) + " Crore");
  if (lakh) parts.push(below1000(lakh) + " Lakh");
  if (thou) parts.push(below1000(thou) + " Thousand");
  if (rest) parts.push(below1000(rest));
  const r = parts.length ? parts.join(" ") : "Zero";
  return `Rupees ${r}${paise ? ` and Paise ${below1000(paise)}` : ""} Only`;
}

// Small CSV reader (quotes, commas inside quotes, CRLF). Returns rows of cells.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}
export const csvCell = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");

export const money = (v: unknown) => Number(v ?? 0);
export const isDay = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
