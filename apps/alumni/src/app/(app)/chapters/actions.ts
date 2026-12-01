"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Groups (chapters, batch groups) and their wall. The database checks who may do what; messages here only make answers clear.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

export async function joinChapter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("chapter_join", { p_chapter: num(f, "id") });
  if (error) return { error: friendly(error.message) };
  return done(data === "pending" ? "Request sent. A group admin will answer it." : "You joined the group.");
}
export async function leaveChapter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("chapter_leave", { p_chapter: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("You left the group.", "/chapters");
}
export async function postToWall(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("group_post_create", { p_chapter: num(f, "chapter_id"), p_body: str(f, "body"), p_parent: num(f, "parent_id"), p_kind: str(f, "kind") === "announcement" ? "announcement" : "post" });
  return error ? { error: friendly(error.message) } : done("Posted.");
}
export async function wallAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const a = str(f, "action"); const id = num(f, "id");
  if (a === "delete") { const { error } = await loose(db).rpc("group_post_delete_own", { p_post: id }); return error ? { error: friendly(error.message) } : done("Removed."); }
  if (a === "report") { const { error } = await loose(db).rpc("group_post_report", { p_post: id, p_reason: str(f, "reason") }); return error ? { error: friendly(error.message) } : done("Thank you. The group admins will look at it."); }
  const { error } = await loose(db).rpc("group_post_action", { p_post: id, p_action: a, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Done.");
}
export async function memberAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("chapter_member_action", { p_chapter: num(f, "chapter_id"), p_member: num(f, "member_id"), p_action: str(f, "action") });
  return error ? { error: friendly(error.message) } : done("Done.");
}

// office
export async function saveChapter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const row = { name: str(f, "name"), kind: str(f, "kind"), description: str(f, "description") || null, join_policy: str(f, "join_policy") === "approval" ? "approval" : "open", status: f.get("archived") === "on" ? "archived" : "active", programme: str(f, "programme") || null, batch_year: num(f, "batch_year") };
  if (!row.name) return { error: "Give the group a name." };
  const q = id ? loose(db).from("chapter").update(row).eq("org_id", org.id).eq("id", id) : loose(db).from("chapter").insert({ org_id: org.id, ...row });
  const { error } = await q;
  return error ? { error: /duplicate|unique/i.test(error.message) ? "A group with this name already exists." : friendly(error.message) } : done("Group saved.");
}
export async function syncBatches(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("chapter_sync_batches", { p_org: org.id });
  if (error) return { error: friendly(error.message) };
  const r = (data as { chapters_made: number; members_added: number }[])?.[0];
  return done(`${r?.chapters_made ?? 0} batch groups made, ${r?.members_added ?? 0} alumni placed in them.`);
}
