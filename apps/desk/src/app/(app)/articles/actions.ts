"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Knowledge base actions. They run with the signed-in person's own session; the database functions check who may edit.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/articles", "layout"); return { ok, go }; };

export async function saveArticle(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = intOrNull(str(f, "id"));
  const title = str(f, "title"), body = str(f, "body");
  if (!title || !body) return { error: "Add a title and the answer." };
  if (title.length > 200 || body.length > 20000) return { error: "The title is up to 200 characters and the answer up to 20,000." };
  const audience = str(f, "audience") || "public";
  if (!["public", "requesters", "agents"].includes(audience)) return { error: "Choose who can read it." };
  const { data, error } = await loose(db).rpc("article_save", {
    p_org: org.id, p_id: id, p_title: title, p_body: body, p_category: intOrNull(str(f, "category_id")), p_audience: audience,
    p_published: f.get("published") === "on", p_slug: str(f, "slug") || null,
  });
  if (error) return { error: friendly(error.message) };
  return id ? done("Saved.") : done("Article added.", `/articles/${data}`);
}

export async function restoreVersion(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("article_restore", { p_org: org.id, p_article: intOrNull(str(f, "id")), p_version: intOrNull(str(f, "version")) });
  return error ? { error: friendly(error.message) } : done("Version restored as the newest version.");
}

export async function saveRelated(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ids = f.getAll("related").map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
  const { error } = await loose(db).rpc("article_set_related", { p_org: org.id, p_article: intOrNull(str(f, "id")), p_ids: ids });
  return error ? { error: friendly(error.message) } : done("Related articles saved.");
}

export async function setEditor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("kb_editor_set", { p_org: org.id, p_user: str(f, "user"), p_on: str(f, "on") === "1" });
  return error ? { error: friendly(error.message) } : done(str(f, "on") === "1" ? "They can now edit articles." : "They can no longer edit articles.");
}
