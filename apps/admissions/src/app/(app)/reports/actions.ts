"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Head: a counsellor's target for one month, or for the whole cycle when the month is empty.
export async function saveTarget(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head sets targets." };
  const user = str(f, "user_id"), month = str(f, "month");
  if (!/^[0-9a-f-]{36}$/i.test(user)) return { error: "Choose a counsellor." };
  if (month && !/^\d{4}-\d{2}$/.test(month)) return { error: "Choose the month." };
  const n = (k: string) => { const v = str(f, k); return v && /^\d{1,7}$/.test(v) ? v : ""; };
  const p = { user_id: user, month: month ? `${month}-01` : "", leads: n("leads"), calls: n("calls"), applications: n("applications"), admissions: n("admissions") };
  const { error } = await loose(ctx.db).rpc("save_target", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/reports/counsellors");
  return { ok: "Target saved." };
}
