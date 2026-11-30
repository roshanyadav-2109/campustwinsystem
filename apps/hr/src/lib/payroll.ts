import "server-only";
import { redirect } from "next/navigation";
import { getCtx, type Ctx } from "@/lib/context";

// Money in Indian digit grouping.
export const inr = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === "" ? "" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export const monthLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export const RUN_STATUS: Record<string, string> = {
  draft: "Draft", calculated: "Calculated", submitted: "Waiting for approval", approved: "Approved", paid: "Paid", reversed: "Reversed",
};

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
