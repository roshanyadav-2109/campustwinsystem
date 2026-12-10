"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Accounts no-dues clearance (0945) for the campuses whose fees these books keep. The database checks the accountant role,
// the campus and that the clearance is open.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function markAccountsClearance(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (ctx.readOnly) return { error: "These books are read-only now." };
  const items = f.getAll("item").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (!items.length) return { error: "Tick the students first." };
  const status = str(f, "status");
  if (!["clear", "due", "automatic"].includes(status)) return { error: "Choose cleared, not cleared or automatic." };
  const raw = str(f, "amount");
  const amount = raw === "" ? null : Number(raw);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return { error: "The amount must be a number." };
  if (status === "due" && !amount && !str(f, "note")) return { error: "Say what is due: an amount or a note." };
  const { data, error } = await loose(ctx.db).rpc("clearance_mark", { p_org: ctx.org.id, p_items: items, p_status: status, p_amount: status === "due" ? amount : null, p_note: str(f, "note") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/fees/clearance");
  return { ok: `${data} student${data === 1 ? "" : "s"} marked.` };
}

export async function checkAccountsAgain(): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("clearance_list", { p_org: ctx.org.id, p_refresh: true });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/fees/clearance");
  return { ok: "Dues checked again." };
}
