"use server";
import { revalidatePath } from "next/cache";
import { requireWriter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly, todayIST } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

export async function makeRecurring(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await requireWriter();
  const doc = str(f, "doc"), next = str(f, "next"), end = str(f, "end"), title = str(f, "title");
  if (!/^\d{1,15}$/.test(doc)) return { error: "Open the invoice or bill and choose Repeat, or type its id." };
  if (!title) return { error: "Give the schedule a name." };
  if (!isDay(next)) return { error: "Choose the first date." };
  if (end && !isDay(end)) return { error: "The end date is not a date." };
  const { error } = await loose(ctx.db).rpc("recurring_from_voucher", { p_voucher: Number(doc), p_title: title, p_freq: str(f, "freq"), p_next: next, p_end: end || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/recurring");
  return { ok: "Schedule saved.", go: "/recurring" };
}

export async function runRecurring(): Promise<ActionResult> {
  const ctx = await requireWriter();
  const { data, error } = await loose(ctx.db).rpc("recurring_run", { p_org: ctx.org.id, p_as_of: todayIST() });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/recurring");
  return { ok: Number(data) ? `${data} draft${Number(data) === 1 ? "" : "s"} made. Review and post them from Invoices or Bills.` : "Nothing is due." };
}

export async function toggleRecurring(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await requireWriter();
  const id = str(f, "id");
  if (!/^\d{1,15}$/.test(id)) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("recurring_set_active", { p_id: Number(id), p_active: str(f, "active") === "1" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/recurring");
  return { ok: "Saved." };
}
