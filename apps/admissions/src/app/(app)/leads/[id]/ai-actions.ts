"use server";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { aiHas, type AiFeature } from "@/lib/ai";

export type AiResult = { error?: string; ok?: string; text?: string };

// The places for AI on a student's page. Each asks again whether the feature is on and whether this person may work on this enquiry.
// Until our AI and calling accounts are connected nothing is sent and nothing is charged.
async function ready(f: AiFeature, lead: number): Promise<AiResult> {
  const ctx = await requireCounsellor();
  if (!(await aiHas(ctx, f))) return { error: "This is not switched on for your institution." };
  const { data } = await loose(ctx.db).from("lead").select("id").eq("org_id", ctx.org.id).eq("id", lead).maybeSingle();
  if (!data) return { error: "This enquiry was not found." };
  return { error: "Not connected yet. Nothing was used from your balance." };
}
export async function aiCall(lead: number): Promise<AiResult> { return ready("ai_calling", lead); }
export async function aiSummary(lead: number): Promise<AiResult> { return ready("call_summary", lead); }
export async function aiWrite(lead: number): Promise<AiResult> { return ready("ready_reply", lead); }
