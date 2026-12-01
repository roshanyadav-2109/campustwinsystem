"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Which Desk teams feed another product's Requests inbox (public.desk_inbox_map_set, 0590). Desk admin only; audited.
export async function setInboxTeams(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const teams = f.getAll("team").map((v) => Number(v)).filter((n) => Number.isSafeInteger(n) && n > 0);
  const { data, error } = await (db as any).schema("public").rpc("desk_inbox_map_set", { p_org: org.id, p_product: String(f.get("product") ?? ""), p_teams: teams });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/linked");
  return { ok: "Queues saved" };
}
