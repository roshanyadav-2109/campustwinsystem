"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { decodeSpec } from "./spec";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveReport(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const spec = decodeSpec(str(f, "s"));
  if (!spec) return { error: "Show the report first, then save it." };
  const p = { id: str(f, "id") || null, name: str(f, "name"), spec, chart: str(f, "chart") || "table", shared: f.get("shared") === "on", schedule: str(f, "schedule") || "none",
    send_to: str(f, "send_to").split(/[\s,;]+/).filter(Boolean).slice(0, 20) };
  if (p.name.length < 2) return { error: "Name the report." };
  const { data, error } = await loose(ctx.db).rpc("save_report", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/reports/custom");
  return { ok: "Saved.", go: `/reports/custom/${data}` };
}

export async function deleteReport(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("delete_report", { p_org: ctx.org.id, p_id: Number(id) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/reports/custom");
  return { ok: "Removed.", go: "/reports/custom" };
}
