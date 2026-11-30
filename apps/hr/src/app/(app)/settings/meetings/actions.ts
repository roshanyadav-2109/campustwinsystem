"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function disconnectCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const provider = String(f.get("provider") ?? "");
  if (provider !== "google" && provider !== "microsoft") return { error: "Unknown calendar." };
  const { error } = await loose(ctx.db).rpc("meeting_disconnect", { p_org: ctx.org.id, p_provider: provider });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/meetings");
  return { ok: "Calendar disconnected. The saved token is deleted." };
}
