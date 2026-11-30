import "server-only";
import { redirect } from "next/navigation";
import { requireBooks, type Ctx } from "@/lib/context";

// Package D (banking). The database checks the same roles again; this only sends people without access home.
export type BankNeed = "view" | "manage" | "secret" | "link";
const ROLES: Record<BankNeed, string[]> = {
  view: ["owner", "finance_head", "accountant", "approver", "auditor"],
  manage: ["owner", "finance_head", "accountant"],
  secret: ["owner", "finance_head"],
  link: ["owner", "finance_head", "accountant", "cashier"],
};
export async function bankCtx(need: BankNeed = "view"): Promise<Ctx & { manage: boolean }> {
  const ctx = await requireBooks();
  if (!ctx.hasAny(ROLES[need])) redirect("/home");
  return { ...ctx, manage: ctx.hasAny(ROLES.manage) && !ctx.readOnly };
}
export const READ_ONLY = "Your plan has ended; the books are read only.";
