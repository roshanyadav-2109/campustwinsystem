"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Marks the signed-in person's own notifications as read (the database only touches their rows).
export async function markRead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = String(f.get("id") ?? "");
  const { error } = await loose(ctx.db).rpc("notification_read", { p_ids: /^\d+$/.test(id) ? [Number(id)] : null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/notifications");
  return { ok: id ? "Marked as read." : "All marked as read." };
}
