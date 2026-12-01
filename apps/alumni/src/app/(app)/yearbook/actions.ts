"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { deleteOrQueue } from "@/lib/r2-queue";
import { issuedTo, headObject, discardIssued } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };

export async function addEntry(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const kind = str(f, "kind") === "memory" ? "memory" : "message";
  const { error } = await loose(db).rpc("yearbook_entry_add", { p_org: org.id, p_year: num(f, "year"), p_kind: kind, p_body: str(f, "body"), p_photo_key: null });
  return error ? { error: friendly(error.message) } : done("Added. It shows to your batch once the organisers approve it.");
}
export async function saveYearbookPhoto(key: string, mime: string, size: number, extra: string): Promise<ActionResult> {
  const { db, org, userId } = await getCtx();
  const year = Number(extra);
  const bad = async (m: string): Promise<ActionResult> => ({ error: m + (await discardIssued(key, userId)) });
  if (!(year > 1900) || !(await issuedTo(key, userId)) || !key.startsWith(`alumni/${org.id}/album/yearbook/${year}/`)) return { error: "This upload is not valid. Try again." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(head.contentType)) return bad("The photo must be a JPEG, PNG or WebP image up to 5 MB.");
  const { error } = await loose(db).rpc("yearbook_entry_add", { p_org: org.id, p_year: year, p_kind: "photo", p_body: null, p_photo_key: key });
  if (error) return bad(friendly(error.message));
  return done("Photo added. It shows to your batch once the organisers approve it.");
}
export async function entryAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id"); const a = str(f, "action");
  if (a === "remove") {
    const { data, error } = await loose(db).rpc("yearbook_entry_remove", { p_id: id });
    if (error) return { error: friendly(error.message) };
    await deleteOrQueue(db, org.id, data as string | null);
    return done("Removed.");
  }
  const { error } = await loose(db).rpc("yearbook_entry_action", { p_id: id, p_action: a, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Done.");
}
