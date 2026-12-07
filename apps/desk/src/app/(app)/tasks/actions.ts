"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { normalizeRef } from "@/lib/refs";
import type { ActionResult } from "@/components/action-form";

// Task actions (migration 0849) run on the signed-in person's own session; the database decides who may do what.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/tasks", "layout"); revalidatePath("/files", "layout"); return go ? { ok, go } : { ok }; };
const fail = (m: string): ActionResult => ({ error: friendly(m) });
const UUID = /^[0-9a-f-]{36}$/i;

async function body(f: FormData, ctx: Awaited<ReturnType<typeof getCtx>>, forUpdate: boolean): Promise<{ in: Record<string, unknown> } | { error: string }> {
  const l = loose(ctx.db);
  const o: Record<string, unknown> = {
    title: str(f, "title"), description: str(f, "description"), priority: str(f, "priority") || "normal", due_date: str(f, "due_date") || null,
    recur: str(f, "recur") || null, recur_until: str(f, "recur_until") || null,
  };
  const ids = f.getAll("assignee").map(String).filter((x) => UUID.test(x));
  if (!forUpdate || f.has("assignee_present")) o.assignees = ids;
  const items = str(f, "items").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 50);
  if (!forUpdate && items.length) o.items = items;
  const file = str(f, "file");
  if (file) o.file_id = num(file);
  else if (forUpdate && f.has("file_present")) o.file_id = null;
  const ticket = str(f, "ticket");
  if (ticket) o.ticket_id = num(ticket);
  const typed = str(f, "request_ref");
  if (typed) {
    const ref = normalizeRef(typed);
    const { data: t } = ref ? await l.from("ticket").select("id").eq("org_id", ctx.org.id).eq("ref", ref).maybeSingle() : { data: null };
    if (!t) return { error: "No request has this reference number. Check it, or leave it empty." };
    o.ticket_id = t.id;
  }
  return { in: o };
}

export async function createTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const b = await body(f, ctx, false);
  if ("error" in b) return fail(b.error);
  const { data, error } = await loose(ctx.db).rpc("task_create", { p_org: ctx.org.id, p_in: b.in });
  return error ? fail(error.message) : done("Task created.", `/tasks/${data}`);
}

export async function updateTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const b = await body(f, ctx, true);
  if ("error" in b) return fail(b.error);
  const { error } = await loose(ctx.db).rpc("task_update", { p_task: num(str(f, "task")), p_in: b.in });
  return error ? fail(error.message) : done("Task saved.");
}

export async function setStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_status", { p_task: num(str(f, "task")), p_status: str(f, "status") });
  return error ? fail(error.message) : done("Status changed.");
}

export async function addItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_item_add", { p_task: num(str(f, "task")), p_label: str(f, "label") });
  return error ? fail(error.message) : done("Item added.");
}

export async function toggleItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_item_set", { p_item: num(str(f, "item")), p_done: str(f, "done") === "1" });
  return error ? fail(error.message) : done("Checklist updated.");
}

export async function removeItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_item_remove", { p_item: num(str(f, "item")) });
  return error ? fail(error.message) : done("Item removed.");
}

export async function addComment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_comment_add", { p_task: num(str(f, "task")), p_body: str(f, "body") });
  return error ? fail(error.message) : done("Comment added.");
}

export async function deleteTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("task_delete", { p_task: num(str(f, "task")) });
  return error ? fail(error.message) : done("Task deleted.", "/tasks");
}
