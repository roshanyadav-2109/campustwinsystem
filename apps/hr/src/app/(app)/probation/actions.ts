"use server";
import { revalidatePath } from "next/cache";
import { actor, intOrNull, isDay, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The database decides who may recommend (the person's head) and who may decide (HR, never for themselves).
export async function recommend(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "employee_id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("recommend_probation", {
    p_employee: id, p_recommendation: str(f, "recommendation") || null, p_months: intOrNull(str(f, "months")), p_comment: str(f, "comment") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Sent to HR." };
}

export async function decide(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "employee_id"));
  const decision = str(f, "decision");
  const day = str(f, "effective");
  const until = str(f, "until");
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("decide_probation", {
    p_employee: id, p_decision: decision || null, p_effective: isDay(day) ? day : null, p_until: isDay(until) ? until : null, p_note: str(f, "note") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
