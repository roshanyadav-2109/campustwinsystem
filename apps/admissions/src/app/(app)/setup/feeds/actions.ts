"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { MAPPING_FIELDS } from "@/lib/channels";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveFeed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes lead feeds." };
  const mapping: Record<string, string> = {};
  for (const [k] of MAPPING_FIELDS) { const v = str(f, `map_${k}`); if (v) mapping[k] = v.slice(0, 120); }
  const p = {
    id: str(f, "id") || null, name: str(f, "name"), kind: str(f, "kind"), source_id: str(f, "source_id"), mapping, confirm_field: str(f, "confirm_field"),
    confirm_values: str(f, "confirm_values").split(/[\n,]/).map((x) => x.trim()).filter(Boolean).slice(0, 50), auto_accept: f.get("auto_accept") === "on",
    is_active: f.get("is_active") === "on", header_name: str(f, "header_name"), header_secret: String(f.get("header_secret") ?? "").trim(),
  };
  if (p.name.length < 2) return { error: "Give the feed a name." };
  if (p.header_name && !/^[A-Za-z0-9-]{1,60}$/.test(p.header_name)) return { error: "The secret header name uses letters, digits and dashes only." };
  const { error } = await loose(ctx.db).rpc("save_feed", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/feeds");
  return { ok: p.id ? "Feed saved." : "Feed added." };
}

export async function newFeedKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Feed not found." };
  const { error } = await loose(ctx.db).rpc("new_feed_key", { p_org: ctx.org.id, p_feed: Number(id) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/feeds");
  return { ok: "New key made. Update the sender with it." };
}

// Meta / LinkedIn keys of an ad feed (1051): public settings and write-only secrets (blank keeps what is saved).
export async function saveFeedKeys(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes lead feeds." };
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Feed not found." };
  const meta = str(f, "kind") === "meta_ads";
  const config = meta ? { page_id: str(f, "page_id"), form_ids: str(f, "form_ids") } : { organization_id: str(f, "organization_id") };
  const secret = meta ? { page_token: str(f, "page_token"), app_secret: str(f, "app_secret") } : { client_secret: str(f, "client_secret"), access_token: str(f, "access_token") };
  const { error } = await loose(ctx.db).rpc("feed_save_keys", { p_org: ctx.org.id, p_feed: Number(id), p_config: config, p_secret: secret });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/feeds");
  return { ok: "Keys saved." };
}
