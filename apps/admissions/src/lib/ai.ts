import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The AI features show for everyone (owner, 28 Dec 2026). One that our console has not switched on (core.ai_feature, 1165) opens "switch on" for the
// main admissions account and "not available" for the rest (components/ai-offer.tsx). Money is sent to the head only.
export type AiFeature = "ai_calling" | "call_summary" | "call_first" | "ready_reply";
export type AiState = { features: AiFeature[]; balance_paise?: number; free_daily?: number; free_left?: number; paise_per_1000_tokens?: number; tokens_left?: number; asked?: AiFeature[]; asked_paise?: number | null };
export const aiOf = cache(async (ctx: Ctx): Promise<AiState> => ((await loose(ctx.db).rpc("ai_state", { p_org: ctx.org.id })).data ?? { features: [] }) as AiState);
export const aiHas = async (ctx: Ctx, f: AiFeature) => (await aiOf(ctx)).features.includes(f);

export const AI_NAME: Record<string, string> = { ai_calling: "AI calling", call_summary: "Call summary", call_first: "Who to call first", ready_reply: "Ready replies", lesson_plan: "Lesson plans", remarks: "Report card remarks", complaints: "Complaint sorting", bills: "Bill reading" };
/** What a person gets from each, in a few words, and how it is paid. */
export const AI_ABOUT: Record<AiFeature, { icon: "phone-fill" | "file" | "ranking" | "chats"; gets: string[]; paid: "minute" | "tokens" }> = {
  ai_calling: { icon: "phone-fill", gets: ["Calls new enquiries by itself", "Speaks Hindi and English", "Hands keen students to a counsellor"], paid: "minute" },
  call_summary: { icon: "file", gets: ["Every call in three lines", "How interested they are", "What to do next"], paid: "minute" },
  call_first: { icon: "ranking", gets: ["The three people to call now", "Picked from score and last contact"], paid: "tokens" },
  ready_reply: { icon: "chats", gets: ["Writes the reply for you", "You read it, then send"], paid: "tokens" },
};
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
