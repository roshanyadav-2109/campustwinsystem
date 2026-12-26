"use server";
import { revalidatePath } from "next/cache";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Own instalment dates for one student (1086). The database checks who may, that the parts add up and that dates are in order.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function setOwnDates(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("read");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const dates = f.getAll("date").map(String), amounts = f.getAll("part").map((v) => String(v).replace(/,/g, "").trim());
  const parts = dates.map((date, i) => ({ date, amount: amounts[i] ?? "" }));
  if (!parts.length || parts.some((p) => !p.date || !(Number(p.amount) > 0))) return { error: "Enter the date and amount of every part." };
  const { error } = await loose(ctx.db).rpc("own_inst_set", {
    p_org: ctx.org.id, p_source: str(f, "source"), p_ref: Number(str(f, "ref")), p_parts: parts, p_reason: str(f, "reason"), p_approved_by: str(f, "approved_by"),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved. The student sees these dates.", go: "/fees/own-dates" };
}

export async function endOwnDates(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("read");
  if (!str(f, "reason")) return { error: "Write the reason." };
  const { error } = await loose(ctx.db).rpc("own_inst_end", { p_org: ctx.org.id, p_id: Number(str(f, "id")), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/fees/own-dates");
  return { ok: "Back to the usual date." };
}
