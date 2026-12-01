"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import { rulesFromForm } from "@/lib/policy";
import type { ActionResult } from "@/components/action-form";

// Package D: placement policy versions, exceptions and opt-out decisions. The database functions check the role (TPO head for
// policy and exceptions, coordinator in scope for opt-outs); these checks only give clearer messages. Actions never redirect().
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/office/policy", "layout"); return { ok, go }; };

export async function savePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isHead } = await getCtx();
  if (!isHead) return { error: "Only the TPO head can change the placement policy." };
  const name = str(f, "name"), year = int(f, "year");
  if (!name) return { error: "Give the policy a name." };
  if (!year || year < 2000 || year > 2100) return { error: "Pick the academic year." };
  const { rules, error: bad } = rulesFromForm(f);
  if (bad) return { error: bad };
  const { data, error } = await loose(db).rpc("save_policy", { p_org: org.id, p_id: int(f, "id"), p_name: name, p_year: year, p_rules: rules });
  return error ? { error: friendly(error.message) } : done("Saved.", `/office/policy?id=${data}`);
}

export async function copyPolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("copy_policy", { p_id: int(f, "id"), p_year: int(f, "year") });
  return error ? { error: friendly(error.message) } : done("Copied to a new draft.", `/office/policy?id=${data}`);
}

export async function activatePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const from = str(f, "from");
  const { error } = await loose(db).rpc("activate_policy", { p_id: int(f, "id"), p_from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null });
  return error ? { error: friendly(error.message) } : done("This version is now the active policy.", "/office/policy");
}

export async function archivePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("archive_policy", { p_id: int(f, "id") });
  return error ? { error: friendly(error.message) } : done("Done.", "/office/policy");
}

// student by roll number (row security limits the lookup to students the person may see)
async function studentByRoll(roll: string): Promise<{ id: number } | { error: string }> {
  const { db, org } = await getCtx();
  if (!roll) return { error: "Enter the roll number." };
  const { data } = await loose(db).from("student").select("id").eq("org_id", org.id).ilike("roll_number", roll.replace(/[%_\\]/g, "\\$&")).limit(2);
  const rows = (data ?? []) as { id: number }[];
  return rows.length === 1 ? rows[0] : { error: "No student with that roll number." };
}

export async function grantException(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, isHead } = await getCtx();
  if (!isHead) return { error: "Only the TPO head can record an exception." };
  const st = await studentByRoll(str(f, "roll"));
  if ("error" in st) return { error: st.error };
  const kind = str(f, "kind") === "bypass" ? "bypass" : "extra_offer";
  const exp = str(f, "expires");
  const { error } = await loose(db).rpc("grant_policy_exception", {
    p_student: st.id, p_kind: kind, p_extra: int(f, "extra") ?? 1, p_reason: str(f, "reason"), p_expires: /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : null,
  });
  return error ? { error: friendly(error.message) } : done("Exception recorded.");
}

export async function revokeException(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("revoke_policy_exception", { p_id: int(f, "id") });
  return error ? { error: friendly(error.message) } : done("Exception ended.");
}

export async function decideOptOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const d = str(f, "decision");
  if (d !== "approve" && d !== "reject") return { error: "Choose approve or turn down." };
  const approve = d === "approve";
  const { error } = await loose(db).rpc("decide_opt_out", { p_id: int(f, "id"), p_approve: approve, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(approve ? "Approved." : "Turned down.");
}
