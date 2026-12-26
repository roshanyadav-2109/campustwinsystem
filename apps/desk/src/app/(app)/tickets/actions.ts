"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { makeUpload, verifyFiles, type UploadAnswer } from "@/lib/attachments";
import { deleteObject } from "@/lib/r2";
import { readAnswers, type Field } from "@/lib/forms";
import { normalizeRef } from "@/lib/refs";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in agent's own session; row security and the database functions decide what is allowed.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const STATUSES = ["open", "in_progress", "waiting", "on_hold", "resolved", "closed"];
const PRIORITIES = ["low", "normal", "high", "urgent"];

async function worker() {
  const ctx = await getCtx();
  if (!ctx.canWork) throw new Error("You can read requests but not change them.");
  return { ctx, db: loose(ctx.db) };
}

export async function presignAgent(i: { name: string; size: number; type: string }): Promise<UploadAnswer> {
  const ctx = await getCtx();
  if (!ctx.canWork) return { error: "You cannot attach files here." };
  const up = await makeUpload({ org: ctx.org.id, subject: `staff:${ctx.userId}`, scope: "staff", name: i.name, size: i.size, type: i.type, allowMedia: true });
  if ("key" in up) await loose(ctx.db).rpc("note_upload", { p_org: ctx.org.id, p_key: up.key });
  return up;
}

async function attach(ctx: Awaited<ReturnType<typeof getCtx>>, ticket: number, message: number | null, raw: string): Promise<string | null> {
  let files: unknown = [];
  try { files = JSON.parse(raw || "[]"); } catch { files = []; }
  const v = await verifyFiles(files, { org: ctx.org.id, subject: `staff:${ctx.userId}`, allowMedia: true });
  if (v.error) return v.error;
  const db = loose(ctx.db);
  for (const f of v.ok) {
    const { error } = await db.rpc("attachment_add", { p_ticket: ticket, p_message: message, p_att: f });
    if (error) { await deleteObject(f.key); return friendly(error.message); }
  }
  return null;
}

// ------------------------------------------------------------ logging a request for someone
export async function logRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const typeId = num(str(f, "type_id"));
  let fields: Field[] = [];
  if (typeId) {
    const { data } = await db.from("form_field").select("key, label, kind, required, options, show_if, help, form_id").eq("org_id", ctx.org.id);
    const { data: ty } = await db.from("ticket_type").select("form_id").eq("org_id", ctx.org.id).eq("id", typeId).maybeSingle();
    fields = ((data ?? []) as (Field & { form_id: number })[]).filter((x) => ty && x.form_id === ty.form_id);
  }
  const name = str(f, "requester_name"), email = str(f, "requester_email").toLowerCase();
  if (!name) return { error: "Add who it is from." };
  if (!str(f, "subject") || !str(f, "description")) return { error: "Add a subject and what they said." };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "The email does not look right." };
  const priority = PRIORITIES.includes(str(f, "priority")) ? str(f, "priority") : "normal";
  const { data, error } = await db.rpc("log_ticket", { p_org: ctx.org.id, p_in: {
    type_id: typeId, subject: str(f, "subject"), description: str(f, "description"), kind: ["request", "complaint", "grievance", "incident"].includes(str(f, "kind")) ? str(f, "kind") : "request",
    priority, answers: readAnswers(f, fields), channel_ref: str(f, "channel") || null, campus_ref: str(f, "campus_ref") || null,
    requester: { name, email, phone: str(f, "requester_phone"), kind: ["student", "parent", "staff", "other"].includes(str(f, "requester_kind")) ? str(f, "requester_kind") : null },
  } });
  if (error) return { error: friendly(error.message) };
  const t = data as { id: number };
  // the campus picked from the list (0893: the database keeps it only if this help desk serves it)
  const campusId = Number(str(f, "campus_id"));
  if (Number.isSafeInteger(campusId) && campusId > 0) await db.from("ticket").update({ campus_id: campusId }).eq("org_id", ctx.org.id).eq("id", t.id);
  if (f.get("assign_me") === "on") await db.rpc("claim_ticket", { p_ticket: t.id });
  const fe = await attach(ctx, t.id, null, str(f, "files"));
  return done(fe ? `Request logged. ${fe}` : "Request logged.", `/tickets/${t.id}`);
}

// ------------------------------------------------------------ working a request
export async function replyRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const id = num(str(f, "id")), body = str(f, "body");
  const internal = str(f, "mode") === "note", formal = str(f, "mode") === "formal";
  const then = str(f, "then");
  if (!id) return { error: "This request is no longer here." };
  if (!body) return { error: internal ? "Write the note." : "Write the reply." };
  if (body.length > 8000) return { error: "Keep it under 8,000 characters." };
  const mentions = f.getAll("mention").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const { data, error } = await db.rpc("agent_reply", { p_ticket: id, p_body: body, p_internal: internal, p_then: STATUSES.includes(then) ? then : null, p_formal: formal, p_mentions: mentions });
  if (error) return { error: friendly(error.message) };
  const fe = await attach(ctx, id, data as number, str(f, "files"));
  return done(fe ? `Sent, but without the file: ${fe}` : internal ? "Note added." : then === "resolved" ? "Replied and resolved." : "Reply sent.");
}

export async function saveFields(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const id = num(str(f, "id"));
  if (!id) return { error: "This request is no longer here." };
  const status = str(f, "status"), priority = str(f, "priority");
  if (!STATUSES.includes(status) || !PRIORITIES.includes(priority)) return { error: "Check the status and priority." };
  const tags = str(f, "tags").split(",").map((t) => t.trim().toLowerCase().replace(/[^a-z0-9 _-]/g, "")).filter(Boolean).slice(0, 20);
  const { error } = await db.from("ticket").update({ status, priority, tags, type_id: num(str(f, "type_id")), category_id: num(str(f, "category_id")) }).eq("org_id", ctx.org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function assignRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await worker();
  const id = num(str(f, "id"));
  if (!id) return { error: "This request is no longer here." };
  const user = str(f, "assignee_id") || null;
  if (user && !/^[0-9a-f-]{36}$/i.test(user)) return { error: "Choose who it goes to." };
  const { error } = await db.rpc("assign_ticket", { p_ticket: id, p_team: num(str(f, "team_id")), p_user: user, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function claimRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await worker();
  const { error } = await db.rpc("claim_ticket", { p_ticket: num(str(f, "id")) });
  return error ? { error: friendly(error.message) } : done("It is yours.");
}

export async function runMacro(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await worker();
  const { error } = await db.rpc("apply_macro", { p_ticket: num(str(f, "id")), p_macro: num(str(f, "macro_id")) });
  return error ? { error: friendly(error.message) } : done("Done.");
}

export async function mergeRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const from = num(str(f, "id"));
  const ref = normalizeRef(str(f, "into"));
  if (!from || !ref) return { error: "Type a part of the other request's number, subject or name and choose it from the list." };
  const { data: t } = await db.from("ticket").select("id").eq("org_id", ctx.org.id).eq("ref", ref).maybeSingle();
  if (!t) return { error: "No request has that number." };
  const { error } = await db.rpc("merge_ticket", { p_from: from, p_into: t.id, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("The two requests are now one.", `/tickets/${t.id}`);
}

export async function linkRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const a = num(str(f, "id"));
  const ref = normalizeRef(str(f, "other"));
  if (!a || !ref) return { error: "Type a part of the other request's number, subject or name and choose it from the list." };
  const { data: t } = await db.from("ticket").select("id").eq("org_id", ctx.org.id).eq("ref", ref).maybeSingle();
  if (!t) return { error: "No request has that number." };
  const { error } = await db.rpc("link_ticket", { p_a: a, p_b: t.id, p_kind: "related" });
  return error ? { error: friendly(error.message) } : done("Added as related.");
}

export async function watchRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await worker();
  const { error } = await db.rpc("watch_ticket", { p_ticket: num(str(f, "id")), p_on: str(f, "on") === "1" });
  return error ? { error: friendly(error.message) } : done(str(f, "on") === "1" ? "You are watching this request." : "You stopped watching.");
}

// ------------------------------------------------------------ many at once, and one-click status
// Ticked rows from the queue: each request goes through the same rules as one by one (desk.bulk_tickets); refused ones are listed.
export async function bulkRequests(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const ids = [...new Set(f.getAll("ids").map(String).filter((x) => /^\d+$/.test(x)).map(Number))].slice(0, 100);
  if (!ids.length) return { error: "Tick at least one request." };
  const what = str(f, "do");
  if (!["claim", "assign", "team", "status", "priority"].includes(what)) return { error: "Choose what to do." };
  const { data, error } = await db.rpc("bulk_tickets", { p_org: ctx.org.id, p_ids: ids, p_action: what, p_value: what === "claim" ? null : str(f, "value"), p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  const r = data as { done: number; failed: { ref: string | null; why: string }[] };
  const verb = { claim: "taken by you", assign: "assigned", team: "moved", status: "updated", priority: "updated" }[what];
  const ok = r.done ? `${r.done} ${r.done === 1 ? "request" : "requests"} ${verb}.` : undefined;
  if (ok) revalidatePath("/", "layout");
  const err = r.failed.length ? `Not changed: ${r.failed.slice(0, 5).map((x) => `${x.ref ?? "a request"} (${friendly(x.why)})`).join("; ")}${r.failed.length > 5 ? `, and ${r.failed.length - 5} more` : ""}.` : undefined;
  return { ok, error: err };
}

// The header buttons on a request: resolve it, or reopen it, without opening the details form.
export async function quickStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, db } = await worker();
  const id = num(str(f, "id")), status = str(f, "status");
  if (!id || !["resolved", "open", "closed", "in_progress"].includes(status)) return { error: "This request is no longer here." };
  const { error } = await db.from("ticket").update({ status }).eq("org_id", ctx.org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done(status === "resolved" ? "Resolved." : status === "open" ? "Reopened." : "Saved.");
}
