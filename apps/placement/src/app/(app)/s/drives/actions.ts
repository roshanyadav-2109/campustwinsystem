"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { RULE_LABEL } from "@/lib/eligibility";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

// The database decides: eligible, before the deadline, drive open, approved resume when the office asks for one.
export async function applyJob(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const [kind, rid] = str(f, "resume").split(":");
  const { error } = await loose(db).rpc("apply", { p_job: Number(f.get("job")), p_resume_kind: kind === "built" || kind === "file" ? kind : null, p_resume_id: Number(rid) || null });
  if (error) {
    // "You are not eligible for this job (min_cgpa, branches)" -> plain words
    const m = /\(([a-z_, ]+)\)$/.exec(error.message);
    if (m && error.message.startsWith("You are not eligible")) return { error: `You are not eligible: ${m[1].split(", ").map((k) => RULE_LABEL[k] ?? k).join("; ")}.` };
    return { error: friendly(error.message) };
  }
  revalidatePath("/s", "layout");
  return { ok: "Applied. You can follow it under My applications." };
}

export async function withdrawApp(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("withdraw_application", { p_app: Number(f.get("id")), p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s", "layout");
  return { ok: "Application withdrawn." };
}
