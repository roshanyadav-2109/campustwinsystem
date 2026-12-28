import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// AI places are shown only for features our console has switched on for this institution (core.ai_feature, 1165). null = nothing on, show nothing.
export type AiFeature = "ai_calling" | "call_summary" | "call_first" | "ready_reply";
export type AiState = { features: AiFeature[]; balance_paise?: number; free_daily?: number; free_left?: number; paise_per_1000_tokens?: number; tokens_left?: number };
export const aiOf = cache(async (ctx: Ctx): Promise<AiState | null> => ((await loose(ctx.db).rpc("ai_state", { p_org: ctx.org.id })).data ?? null) as AiState | null);
export const aiHas = async (ctx: Ctx, f: AiFeature) => !!(await aiOf(ctx))?.features.includes(f);

export const AI_NAME: Record<string, string> = { ai_calling: "AI calling", call_summary: "Call summary", call_first: "Who to call first", ready_reply: "Ready replies", lesson_plan: "Lesson plans", remarks: "Report card remarks", complaints: "Complaint sorting", bills: "Bill reading" };
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
