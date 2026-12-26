"use server";
import { revalidatePath } from "next/cache";
import { actor, done, intOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { TASK_ROLES } from "@/lib/recruit";
import { DOC_KINDS } from "@/lib/people";
import type { ActionResult } from "@/components/action-form";

export async function setTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  const status = str(f, "status");
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("set_task", { p_task: id, p_status: status, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(status === "done" ? "Marked as done." : status === "skipped" ? "Skipped." : "Reopened.");
}

export async function startOnboarding(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const emp = intOrNull(str(f, "employee_id"));
  const tpl = intOrNull(str(f, "template_id"));
  if (!emp || !tpl) return { error: "Choose the person and the checklist." };
  const { data, error } = await ldb.rpc("start_onboarding", { p_employee: emp, p_template: tpl });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/onboarding?e=${emp}`, ok: `${data} tasks added.` };
}

export async function addTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can add tasks." };
  const emp = intOrNull(str(f, "employee_id"));
  const title = str(f, "title");
  const role = str(f, "assignee_role");
  if (!emp || !title || !TASK_ROLES.some(([k]) => k === role)) return { error: "Give the task a name and choose who does it." };
  const due = str(f, "due_on");
  const { data: e } = await ldb.from("employee").select("id, manager_id").eq("org_id", org.id).eq("id", emp).maybeSingle();
  if (!e) return { error: "Staff member not found." };
  const { error } = await ldb.from("onboarding_task").insert({
    org_id: org.id, employee_id: emp, title, assignee_role: role, due_on: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
    assignee_employee_id: role === "employee" ? emp : role === "manager" ? e.manager_id : null,
  });
  return error ? { error: friendly(error.message) } : done("Task added.");
}

export async function deleteTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can remove tasks." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.from("onboarding_task").delete().eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

// ------------------------------------------------------------ checklist templates
export async function saveChecklist(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can change checklists." };
  const id = intOrNull(str(f, "id"));
  const name = str(f, "name");
  if (!name) return { error: "Give the checklist a name." };
  const row = { name, staff_category: str(f, "staff_category") || null, active: id ? f.get("active") === "on" : true };
  const res = id ? await ldb.from("onboarding_template").update(row).eq("org_id", org.id).eq("id", id)
                 : await ldb.from("onboarding_template").insert({ org_id: org.id, ...row });
  return res.error ? { error: res.error.message.includes("duplicate") ? "A checklist with this name already exists." : friendly(res.error.message) } : done("Saved.");
}

export async function addChecklistTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can change checklists." };
  const tpl = intOrNull(str(f, "template_id"));
  const title = str(f, "title");
  const role = str(f, "assignee_role");
  const kind = str(f, "document_kind");
  if (!tpl || !title || !TASK_ROLES.some(([k]) => k === role)) return { error: "Give the task a name and choose who does it." };
  if (kind && !DOC_KINDS.some(([k]) => k === kind)) return { error: "Choose a document kind from the list." };
  const days = Number(str(f, "due_after_days") || 0);
  if (!Number.isInteger(days) || days < -60 || days > 365) return { error: "Due days must be between -60 and 365." };
  const { count } = await ldb.from("onboarding_template_task").select("id", { count: "exact", head: true }).eq("template_id", tpl);
  const { error } = await ldb.from("onboarding_template_task").insert({
    org_id: org.id, template_id: tpl, title, detail: str(f, "detail") || null, assignee_role: role, due_after_days: days, document_kind: kind || null, sort: ((count as number | null) ?? 0) * 10 + 10,
  });
  return error ? { error: friendly(error.message) } : done("Task added.");
}

export async function deleteChecklistTask(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can change checklists." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.from("onboarding_template_task").delete().eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}
