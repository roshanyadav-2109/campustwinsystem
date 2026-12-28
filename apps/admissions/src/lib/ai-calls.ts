import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

export type AiCall = { id: number; lead_id: number; full_name: string; lead_no: string; programme: string | null; stage: string; at: string; by_name: string | null; seconds: number | null; outcome: string | null; note: string | null; summary: string | null; mood: string | null; next_step: string | null; by_ai: boolean };
/** Calls of the session on the screen, newest first, that this person may see (adm.ai_calls, 1167). */
export const callsOf = async (ctx: Ctx) => ((await loose(ctx.db).rpc("ai_calls", { p_org: ctx.org.id })).data ?? []) as AiCall[];
export const MOOD_TONE: Record<string, "ok" | "info" | "warn" | "bad"> = { "Very interested": "ok", Interested: "info", Unsure: "warn", "Not interested": "bad" };
