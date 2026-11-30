"use server";
import { actor, done, intOrNull, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function saveOptions(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const emp = intOrNull(str(f, "employee"));
  if (!emp) return { error: "Not found." };
  const vpf = numOrNull(str(f, "vpf_pct")) ?? 0;
  if (vpf < 0 || vpf > 100) return { error: "Voluntary PF is a percentage from 0 to 100." };
  const on = (k: string) => f.get(k) === "on";
  const { error } = await ldb.rpc("save_stat_options", {
    p_org: org.id, p_employee: emp, p_data: {
      pf_applicable: on("pf_applicable"), esi_applicable: on("esi_applicable"), pt_applicable: on("pt_applicable"), gratuity_applicable: on("gratuity_applicable"),
      pf_wage_mode: str(f, "pf_wage_mode") === "actual" ? "actual" : "ceiling", vpf_pct: vpf, eps_member: on("eps_member"), lwf_applicable: on("lwf_applicable"),
    },
  });
  return error ? { error: friendly(error.message) } : done("Saved.");
}
