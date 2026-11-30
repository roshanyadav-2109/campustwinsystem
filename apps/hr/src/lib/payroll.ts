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
