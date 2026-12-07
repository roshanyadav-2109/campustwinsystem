"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { normalizeRef } from "@/lib/refs";
import type { ActionResult } from "@/components/action-form";

// E-office file actions (migration 0848). Everything runs on the signed-in person's own session; the database decides who may act
// (only the person holding a file can note, forward, return, decide or close it).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/files", "layout"); return go ? { ok, go } : { ok }; };
const fail = (m: string): ActionResult => ({ error: friendly(m) });

export async function createFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const l = loose(ctx.db);
  let ticket: number | null = num(str(f, "ticket"));
  const typed = str(f, "request_ref");
  if (typed) {
    const ref = normalizeRef(typed);
    const { data: t } = ref ? await l.from("ticket").select("id").eq("org_id", ctx.org.id).eq("ref", ref).maybeSingle() : { data: null };
    if (!t) return fail("No request has this reference number. Check it, or leave it empty.");
    ticket = t.id as number;
  }
  const { data, error } = await l.rpc("eo_file_create", {
    p_org: ctx.org.id,
    p_in: { subject: str(f, "subject"), category: str(f, "category"), priority: str(f, "priority") || "normal", confidential: f.get("confidential") === "on",
      ticket_id: ticket, note: str(f, "note"), link_title: str(f, "link_title"), link_url: str(f, "link_url") },
  });
  return error ? fail(error.message) : done("File created.", `/files/${data}`);
}

export async function addNote(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_note_add", { p_file: num(str(f, "file")), p_body: str(f, "body") });
  return error ? fail(error.message) : done("Noting added.");
}

export async function addLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_link_add", { p_file: num(str(f, "file")), p_title: str(f, "title"), p_url: str(f, "url") });
  return error ? fail(error.message) : done("Link added.");
}

// "to" is u:<user id> for a person or p:<post id> for a post
export async function forwardFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const to = str(f, "to");
  const person = to.startsWith("u:") && /^[0-9a-f-]{36}$/i.test(to.slice(2)) ? to.slice(2) : null;
  const post = to.startsWith("p:") ? num(to.slice(2)) : null;
  const { error } = await loose(db).rpc("eo_forward", {
    p_file: num(str(f, "file")), p_to_user: person, p_to_position: post, p_action: str(f, "action"), p_instruction: str(f, "instruction") || null, p_note: str(f, "note") || null,
  });
  return error ? fail(error.message) : done("File sent.", "/files");
}

export async function returnFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_return", { p_file: num(str(f, "file")), p_remarks: str(f, "remarks") });
  return error ? fail(error.message) : done("File returned.", "/files");
}

export async function decideFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_decide", { p_file: num(str(f, "file")), p_decision: str(f, "decision"), p_remarks: str(f, "remarks") || null });
  return error ? fail(error.message) : done("Decision recorded.");
}

export async function closeFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_close", { p_file: num(str(f, "file")), p_decision: str(f, "decision"), p_remarks: str(f, "remarks") });
  return error ? fail(error.message) : done("File closed.");
}

export async function reopenFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_reopen", { p_file: num(str(f, "file")), p_reason: str(f, "reason") });
  return error ? fail(error.message) : done("File reopened.");
}

export async function archiveFile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eo_archive", { p_file: num(str(f, "file")) });
  return error ? fail(error.message) : done("File archived.");
}

export async function savePost(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const holder = str(f, "holder");
  const { error } = await loose(ctx.db).rpc("eo_position_set", {
    p_org: ctx.org.id, p_id: num(str(f, "id")), p_name: str(f, "name"), p_holder: /^[0-9a-f-]{36}$/i.test(holder) ? holder : null, p_active: f.get("active") === "on",
  });
  return error ? fail(error.message) : done("Post saved.");
}

export async function saveFileSetting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("eo_setting_set", { p_org: ctx.org.id, p_prefix: str(f, "prefix"), p_days: num(str(f, "days")) });
  return error ? fail(error.message) : done("Saved.");
}
