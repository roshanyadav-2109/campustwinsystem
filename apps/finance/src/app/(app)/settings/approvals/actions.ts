"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { APPROVAL_KINDS } from "@/lib/access";
import type { ActionResult } from "@/components/action-form";

// The owner (or a Finance Head) sets when a second person must approve. The database checks the role again
// (fin.approval_policy_set) and records the change in the audit trail.
export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const kind = String(f.get("kind") ?? "");
  const def = APPROVAL_KINDS.find((k) => k.kind === kind);
  if (!def) return { error: "Unknown rule." };
  if (!ctx.isOwner && !ctx.isHead) return { error: "Only the owner or a Finance Head sets approval rules." };
  const mode = String(f.get("mode") ?? "");
  const raw = String(f.get("threshold") ?? "").replace(/,/g, "").trim();
  const threshold = raw === "" ? null : Number(raw);
  if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0 || Math.abs(Math.round(threshold * 100) - threshold * 100) > 1e-6)) return { error: "Enter the amount in rupees, for example 50000." };
  if (!["always", "above", "off"].includes(mode)) return { error: "Choose when approval is needed." };
  if (mode === "above" && threshold === null) return { error: "Enter the amount above which approval is needed." };
  const { error } = await loose(ctx.db).rpc("approval_policy_set", {
    p_org: ctx.org.id, p_kind: kind, p_required: mode !== "off", p_threshold: mode === "above" ? threshold : null,
    p_checker: def.head ? "finance_head" : String(f.get("checker") ?? "approver") === "finance_head" ? "finance_head" : "approver",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/approvals");
  return { ok: "Rule saved." };
}
