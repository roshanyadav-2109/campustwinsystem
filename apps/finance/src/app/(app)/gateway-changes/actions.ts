"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// "Mark as seen": clears the banner for this login only. The database checks the role again (fin.gateway_alerts_seen).
export async function markGatewayChangesSeen(): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHead) return { error: "Only the account owner or a Finance Head can do this." };
  const { error } = await loose(ctx.db).rpc("gateway_alerts_seen", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/gateway-changes");
  return { ok: "Marked as seen." };
}
