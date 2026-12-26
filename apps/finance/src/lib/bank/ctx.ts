import "server-only";
import { redirect } from "next/navigation";
import { getCtx, requireBooks, requireFeature, type Ctx } from "@/lib/context";

// Package D (banking). The database checks the same roles again; this only sends people without access home.
export type BankNeed = "view" | "manage" | "secret" | "link";
const ROLES: Record<BankNeed, string[]> = {
  view: ["owner", "finance_head", "accountant", "approver", "auditor"],
  manage: ["owner", "finance_head", "accountant"],
  secret: ["owner", "finance_head"],
  link: ["owner", "finance_head", "accountant", "cashier"],
};
// Payment links (and their Razorpay settings) are part of Finance Basic too (owner decision D13, 0864): without books they need only
// the fee screens; every other banking screen needs the books.
export async function bankCtx(need: BankNeed = "view"): Promise<Ctx & { manage: boolean }> {
  const base = await getCtx();
  const ctx = (need === "link" || need === "secret") && !base.books ? await requireFeature("fees") : await requireBooks();
  if (!ctx.hasAny(ROLES[need])) redirect("/home");
  return { ...ctx, manage: ctx.hasAny(ROLES.manage) && !ctx.readOnly };
}
export const READ_ONLY = "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.";
