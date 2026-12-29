import "server-only";
import { redirect } from "next/navigation";
import { getCtx, type Ctx } from "@/lib/context";

// Money in Indian digit grouping.
export const inr = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === "" ? "" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export const monthLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export const RUN_STATUS: Record<string, string> = {
  draft: "Draft", calculated: "Ready to check", submitted: "Waiting for approval", approved: "Approved", paid: "Paid", reversed: "Cancelled",
};

// 0900: a person whose role is limited to some campuses sees run totals of their campuses' payslips only.
// hr.run_campus_totals gives null for everyone else (use the run's own totals); a run missing from it has none of theirs.
// Money is null when it is hidden (fewer than 3 people, for people who see totals only).
type RunTotals = { id: number; employee_count: number; total_gross: number | null; total_deduction: number | null; total_net: number | null; employer_cost_amount?: number | null };
type CampusTotal = { employees: number; gross: number | null; deduction: number | null; net: number | null; employer_cost: number | null };
export type CampusTotals = Record<string, CampusTotal> | null;
export function withCampusTotals<R extends RunTotals>(r: R, ct: CampusTotals): R {
  if (!ct) return r;
  const t = ct[String(r.id)];
  return { ...r, employee_count: t?.employees ?? 0, total_gross: t ? t.gross : 0, total_deduction: t ? t.deduction : 0, total_net: t ? t.net : 0,
    employer_cost_amount: t ? t.employer_cost : 0 };
}

export const canManagePay = (c: Ctx) => c.roles.includes("payroll") || c.roles.includes("hr_head");
export const canViewPay = (c: Ctx) => c.canSeePay;

// Payroll, HR Head and Accounts only (the database repeats every check).
export async function requirePayView(): Promise<Ctx> {
  const c = await getCtx();
  if (!canViewPay(c)) redirect("/home");
  return c;
}
// The account owner sees run totals only; nothing individual.
export async function requirePayOrOwner(): Promise<Ctx> {
  const c = await getCtx();
  if (!canViewPay(c) && !c.isOwner) redirect("/home");
  return c;
}
export async function requirePayManage(): Promise<Ctx> {
  const c = await getCtx();
  if (!canManagePay(c)) redirect("/home");
  return c;
}

export const FREQ: Record<string, string> = { monthly: "Monthly", semi_monthly: "Semi-monthly", fortnightly: "Fortnightly", weekly: "Weekly" };
const dm = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const dmy = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// "March 2026" for a monthly run, "30 Jul to 5 Aug 2026" for a pay period.
export const periodLabel = (r: { month: string; frequency?: string | null; period_start?: string | null; period_end?: string | null }) =>
  !r.frequency || r.frequency === "monthly" || !r.period_start || !r.period_end ? monthLabel(r.month) : `${dm(r.period_start)} to ${dmy(r.period_end)}`;
// An amount in a foreign currency, for example "USD 1,384.61".
export const money = (cur: string, n: number | string | null | undefined) => (n === null || n === undefined || n === "" ? "" : `${cur} ${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
