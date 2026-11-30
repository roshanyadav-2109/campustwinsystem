"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Phase 4: statutory settings. The database functions check who may change what.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveStatSetting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const data: Record<string, unknown> = {};
  for (const k of ["legal_name", "address", "tan", "employer_pan", "pf_code", "esi_code", "signatory_name", "signatory_title", "bonus_min_wage", "bonus_min_wage_note"]) data[k] = str(f, k);
  data.apply_wage_rule = f.get("apply_wage_rule") === "on";
  const { error } = await loose(ctx.db).rpc("save_stat_setting", { p_org: ctx.org.id, p_data: data });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/statutory");
  return { ok: "Statutory settings saved." };
}

export async function saveRegistration(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const kind = str(f, "kind");
  if (kind !== "pt" && kind !== "lwf") return { error: "Choose Professional Tax or Labour Welfare Fund." };
  const { error } = await loose(ctx.db).rpc("save_stat_registration", { p_org: ctx.org.id, p_kind: kind, p_state: str(f, "state"), p_number: str(f, "number") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/statutory");
  return { ok: "Registration saved. Leave the number empty to remove it." };
}
