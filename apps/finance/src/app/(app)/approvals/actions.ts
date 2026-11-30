"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The database enforces who may decide and that nobody decides their own request; these only give clearer messages.
export async function decide(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(String(f.get("id") ?? ""));
  const approve = String(f.get("verdict") ?? "") === "approve";
  if (!Number.isInteger(id) || id <= 0) return { error: "Request not found." };
  const reason = String(f.get("reason") ?? "").trim();
  if (!approve && !reason) return { error: "Say why you are turning it down." };
  const { error } = await loose(ctx.db).rpc("approval_decide", { p_id: id, p_approve: approve, p_reason: reason || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/approvals");
  return { ok: approve ? "Approved. The person who asked can now go ahead." : "Turned down." };
}

export async function withdraw(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(String(f.get("id") ?? ""));
  if (!Number.isInteger(id) || id <= 0) return { error: "Request not found." };
  const { error } = await loose(ctx.db).rpc("approval_cancel", { p_id: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/approvals");
  return { ok: "Withdrawn." };
}
