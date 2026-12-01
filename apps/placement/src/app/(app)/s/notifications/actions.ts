"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function readNotices(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("notification_read", { p_org: org.id, p_id: null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Marked as read." };
}
