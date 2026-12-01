import "server-only";
import { redirect } from "next/navigation";
import { requireSetUp, type Ctx } from "@/lib/context";

// Who may open the giving office screens (package D). The database enforces the same rules (alum._money, alum._office);
// this only sends people to a page they can use.
/** Finance role or owner: gateway, PAN, recording, statements. */
export async function requireMoney(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isFinance && !ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
/** Finance, owner or office admin: donation lists without PAN, campaigns, pledges. */
export async function requireGivingOffice(): Promise<Ctx> {
  const ctx = await requireSetUp();
  if (!ctx.isFinance && !ctx.isOfficeAdmin && !ctx.isOwner && !ctx.billing.platformOwner) redirect("/home");
  return ctx;
}
