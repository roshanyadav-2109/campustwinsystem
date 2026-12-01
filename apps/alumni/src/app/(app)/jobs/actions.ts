"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

export async function postJob(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId, isOffice } = await getCtx();
  const url = str(f, "apply_url"); const closes = str(f, "closes_on");
  if (!str(f, "title") || !str(f, "company")) return { error: "Give the title and the company." };
  if (url && !/^(https:\/\/|mailto:)\S+$/.test(url)) return { error: "The apply link must start with https:// or mailto:" };
  if (closes && !isDay(closes)) return { error: "Check the closing date." };
  if (!memberId && !isOffice) return { error: "Only verified alumni and the alumni office can post jobs." };
  const { data, error } = await loose(db).from("job").insert({
    org_id: org.id, title: str(f, "title"), company: str(f, "company"), location: str(f, "location") || null, apply_url: url || null, description: str(f, "description") || null,
    closes_on: closes || null, job_type: str(f, "job_type") || "job", industry: str(f, "industry") || null, experience: str(f, "experience") || null, remote: str(f, "remote") || "onsite",
    member_id: memberId,
  }).select("moderation").single();
  if (error) return { error: friendly(error.message) };
  return done(data?.moderation === "approved" ? "Posted." : "Posted. It shows on the board once the alumni office approves it.", "/jobs");
}
export async function closeJob(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("job").update({ status: f.get("open") === "1" ? "open" : "closed" }).eq("org_id", org.id).eq("id", num(f, "id") ?? -1);
  return error ? { error: friendly(error.message) } : done("Saved.");
}
export async function toggleSave(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Only verified alumni can save jobs." };
  const id = num(f, "id") ?? -1;
  const q = f.get("saved") === "1" ? loose(db).from("saved_job").delete().eq("job_id", id).eq("member_id", memberId) : loose(db).from("saved_job").upsert({ org_id: org.id, job_id: id, member_id: memberId });
  const { error } = await q;
  return error ? { error: friendly(error.message) } : done("Saved.");
}
export async function askReferral(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("referral_ask", { p_job: num(f, "job_id"), p_message: str(f, "message") });
  return error ? { error: friendly(error.message) } : done("Your request was sent to the poster. Nothing is promised about hiring.");
}
export async function decideReferral(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("referral_decide", { p_id: num(f, "id"), p_accept: f.get("accept") === "1", p_response: str(f, "response") || null });
  return error ? { error: friendly(error.message) } : done("Answer sent.");
}
export async function withdrawReferral(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("referral_withdraw", { p_id: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("Request withdrawn.");
}
export async function moderateJob(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("job_moderate", { p_job: num(f, "id"), p_approve: f.get("approve") === "1", p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Done.");
}
