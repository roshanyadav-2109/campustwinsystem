"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The network's name and colour, and the calendar connection for event video links (0977). The database decides who may
// (alum.it_brand_save, alum.meeting_disconnect: an office admin or the IT coordinator).
export async function saveBrand(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const name = String(f.get("brand_name") ?? "").trim(), colour = String(f.get("colour") ?? "").trim();
  if (!name || name.length > 120) return { error: "Enter the name to show (up to 120 letters)." };
  if (!/^#[0-9a-fA-F]{6}$/.test(colour)) return { error: "Choose a colour." };
  const { data, error } = await loose(ctx.db).rpc("it_brand_save", { p_org: ctx.org.id, p_name: name, p_colour: colour });
  if (error) return { error: friendly(error.message) };
  if (data?.error) return { error: String(data.error) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function disconnectCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const p = String(f.get("provider") ?? "");
  if (p !== "google" && p !== "microsoft") return { error: "Choose a calendar." };
  const { error } = await loose(ctx.db).rpc("meeting_disconnect", { p_org: ctx.org.id, p_provider: p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/it/settings");
  return { ok: "Disconnected." };
}
