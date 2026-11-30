"use server";
import { actor, done, isDay } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export type Regime = {
  regime: string; projected_income: number; std: number; hra_exempt: number; d80c: number; other: number; pt: number; nps: number; deductions: number; taxable: number;
  slab_tax: number; rebate: number; surcharge: number; cess: number; total_tax: number; monthly_tds: number;
};
export type Compare = {
  employee: string; code: string; fy: string; current_regime: string; locked: boolean; lock_month: number | null; months_left: number; band: string; metro: boolean;
  prev_income: number; ytd_taxable: number; ytd_tds: number; prev_tds: number; monthly_taxable: number; projected_income: number;
  items: { code: string; label: string | null; declared: number; verified: number | null; status: string; counted: number }[];
  old: Regime; new: Regime; better: "old" | "new"; saving: number;
};

// Read-only: nothing is saved. The database function checks who may see this person's pay and logs the view.
export async function compare(employeeId: number, fy: string, items: Record<string, number>, metro: boolean | null): Promise<{ error: string } | { data: Compare }> {
  const a = await actor();
  if (!isDay(fy) || !fy.endsWith("-04-01")) return { error: "Choose the financial year." };
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(items ?? {})) if (/^[a-z0-9_]{1,40}$/.test(k) && Number.isFinite(v) && v >= 0 && v < 1e9) clean[k] = v;
  const whatif: Record<string, unknown> = { items: clean };
  if (metro !== null) whatif.metro = metro;
  const { data, error } = await a.ldb.rpc("tax_compare", { p_org: a.org.id, p_employee: employeeId, p_fy: fy, p_whatif: whatif });
  if (error) return { error: friendly(error.message) };
  return { data: data as Compare };
}

// Uses the existing save function, which refuses once the organisation's regime lock month has passed (payroll can still change it).
export async function switchRegime(employeeId: number, fy: string, regime: string): Promise<ActionResult> {
  const a = await actor();
  if (regime !== "old" && regime !== "new") return { error: "Choose a tax regime." };
  if (!isDay(fy) || !fy.endsWith("-04-01")) return { error: "Choose the financial year." };
  const { error } = await a.ldb.rpc("save_tax_declaration", { p_org: a.org.id, p_employee: employeeId, p_fy: fy, p_data: { regime } });
  if (error) return { error: friendly(error.message) };
  return done(`Switched to the ${regime} regime.`);
}
