"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// No-dues clearance for hostel, mess and transport (0945). Each call runs in the person's own session; the database checks
// the area, the units and the students they look after.
const AREAS = ["hostel", "mess", "transport"];

export async function markClearance(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const area = str(f, "area");
  if (!AREAS.includes(area)) return { error: "Choose hostel, mess or transport." };
  const items = f.getAll("item").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (!items.length) return { error: "Tick the students first." };
  const status = str(f, "status");
  if (!["clear", "due", "automatic"].includes(status)) return { error: "Choose cleared, not cleared or automatic." };
  const amount = numOrNull(str(f, "amount"));
  if (amount !== null && amount < 0) return { error: "The amount cannot be negative." };
  if (status === "due" && !amount && !str(f, "note")) return { error: "Say what is due: an amount or a note." };
  const { data, error } = await loose(ctx.db).rpc("ops_clearance_mark", { p_area: area, p_items: items, p_status: status, p_amount: status === "due" ? amount : null, p_note: str(f, "note") || null });
  if (error) return { error: dbError(error, "Could not mark the students.") };
  revalidatePath("/clearance");
  return { ok: `${data} student${data === 1 ? "" : "s"} marked.` };
}

export async function checkAgain(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  const area = str(f, "area");
  if (!AREAS.includes(area)) return { error: "Choose hostel, mess or transport." };
  const { error } = await loose(ctx.db).rpc("ops_clearance", { p_area: area, p_refresh: true });
  if (error) return { error: dbError(error, "Could not check again.") };
  revalidatePath("/clearance");
  return { ok: "Dues checked again." };
}
