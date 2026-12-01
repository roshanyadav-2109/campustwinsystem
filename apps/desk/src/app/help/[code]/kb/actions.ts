"use server";
import { kbDb, isCode, isSlug, clientIp, voterHash, tooMany } from "@/lib/kb";
import type { ActionResult } from "@/components/action-form";

// "Was this helpful" on an article, and "this solved it" on the request form. One of each per visitor and article.
export async function sendFeedback(_: ActionResult, f: FormData): Promise<ActionResult> {
  const code = String(f.get("code") ?? ""), slug = String(f.get("slug") ?? ""), kind = String(f.get("kind") ?? "");
  if (!isCode(code) || !isSlug(slug) || !["yes", "no", "deflected"].includes(kind)) return { error: "That did not work." };
  const ip = await clientIp();
  if (tooMany(`fb:${ip}`, 30)) return { error: "Too many answers in a short time. Try again in a minute." };
  const { error } = await kbDb().rpc("kb_feedback", { p_code: code, p_slug: slug, p_voter: await voterHash(ip, code, slug), p_kind: kind });
  return error ? { error: "That did not work." } : { ok: kind === "no" ? "Thank you. We will improve this answer." : "Thank you for telling us." };
}
