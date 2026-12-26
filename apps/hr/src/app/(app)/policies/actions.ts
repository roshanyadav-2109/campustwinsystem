"use server";
import { revalidatePath } from "next/cache";
import { actor, intOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The database decides: HR writes and publishes; each person confirms only for themselves.
export async function savePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const { error } = await ldb.rpc("save_staff_policy", {
    p_org: org.id, p_id: intOrNull(str(f, "id")), p_title: str(f, "title"), p_body: str(f, "body") || null,
    p_link: str(f, "link") || null, p_category: str(f, "category") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: "/policies" };
}

export async function setPolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const status = str(f, "status");
  const { error } = await ldb.rpc("set_staff_policy", { p_id: id, p_status: status });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: status === "published" ? "Published." : "Withdrawn." };
}

export async function confirmPolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  const version = intOrNull(str(f, "version"));
  if (!id || !version) return { error: "Not found." };
  if (f.get("read") !== "on") return { error: "Tick the box to confirm you have read it." };
  const { error } = await ldb.rpc("ack_staff_policy", { p_id: id, p_version: version });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Recorded." };
}
