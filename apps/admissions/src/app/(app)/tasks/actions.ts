"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/leads";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (v: string) => (/^\d{1,18}$/.test(v) ? Number(v) : null);

// A task on an enquiry: a title and a time it is due. Heads may give it to another counsellor (the database checks).
export async function addTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const lead = num(str(f, "lead"));
  if (!lead) return { error: "Enquiry not found." };
  const title = str(f, "title");
  if (title.length < 2) return { error: "Write the task." };
  const due = fromLocalInput(str(f, "due_at"));
  if (!due) return { error: "Choose when it is due." };
  const owner = str(f, "owner_id");
  const p: Record<string, unknown> = { title: title.slice(0, 200), due_at: due };
  if (owner && /^[0-9a-f-]{36}$/i.test(owner)) p.owner_id = owner;
  const { error } = await loose(ctx.db).rpc("save_task", { p_org: ctx.org.id, p_lead: lead, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${lead}`);
  revalidatePath("/tasks");
  return { ok: "Task added." };
}

export async function doneTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const task = num(str(f, "task"));
  if (!task) return { error: "Task not found." };
  const { error } = await loose(ctx.db).rpc("done_task", { p_org: ctx.org.id, p_task: task });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Done." };
}
