import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The AI features show for everyone (owner, 28 Dec 2026). One that our console has not switched on (core.ai_feature, 1165) opens "switch on" for the
// main admissions account and "not available" for the rest (components/ai-offer.tsx). Money is sent to the head only.
export type AiFeature = "ai_calling" | "call_summary" | "call_first" | "ready_reply";
export type AiState = { features: AiFeature[]; balance_paise?: number; free_daily?: number; free_left?: number; paise_per_1000_tokens?: number; tokens_left?: number; asked?: AiFeature[]; asked_paise?: number | null; /** GST on a recharge, 0 when our console does not add it (1172) */ gst_pct?: number; asked_gst_paise?: number | null };
export const aiOf = cache(async (ctx: Ctx): Promise<AiState> => ((await loose(ctx.db).rpc("ai_state", { p_org: ctx.org.id })).data ?? { features: [] }) as AiState);
export const aiHas = async (ctx: Ctx, f: AiFeature) => (await aiOf(ctx)).features.includes(f);

export const AI_NAME: Record<string, string> = { ai_calling: "AI calling", call_summary: "Call summary", call_first: "Who to call first", ready_reply: "Ready replies", lesson_plan: "Lesson plans", remarks: "Report card remarks", complaints: "Complaint sorting", bills: "Bill reading" };
/** Each feature in full: what it is, how it works, what a person gets and how it is paid. The card shows `about`. */
export const AI_ABOUT: Record<AiFeature, { icon: "phone-fill" | "file" | "ranking" | "chats"; about: string; steps: string[]; gets: string[]; paid: "minute" | "tokens" }> = {
  ai_calling: {
    icon: "phone-fill", about: "A calling assistant that rings the student for you, answers the first questions and finds out who is really interested, so counsellors talk to the right students.",
    steps: ["Press AI call on a student, or Call in the list of new enquiries", "It calls, talks about the programme and asks what the student wants", "Keen students go to a counsellor with notes of the call"],
    gets: ["Rings the student with one press, from 10 am to 7 pm", "Speaks Hindi and English", "Call result saved on the student's page", "Students who opted out are never called"], paid: "minute",
  },
  call_summary: {
    icon: "file", about: "Turns a recorded call into a short note, so nobody has to listen again or type what was said.",
    steps: ["A recorded call ends", "Press Sum up this call on the student's page", "The note is saved in the student's activity"],
    gets: ["Every call in three lines", "How interested they are", "What to do next"], paid: "minute",
  },
  call_first: {
    icon: "ranking", about: "Looks at all follow-ups that are due and picks the people worth calling first, with the reason for each.",
    steps: ["Open Follow-ups", "It weighs score, stage and days since the last contact", "The three people to call now come on top"],
    gets: ["The three people to call now", "The reason beside each name", "Fewer good students missed on busy days"], paid: "tokens",
  },
  ready_reply: {
    icon: "chats", about: "Writes a reply to the student from their programme, stage and last talk. Nothing is sent until a person has read it.",
    steps: ["Open Message on a student's page", "Press Write for me", "Read it, change what you like, then send"],
    gets: ["Writes the reply for you", "Works for email, SMS and WhatsApp", "You always read it before it goes"], paid: "tokens",
  },
};
export { rupees, short } from "@/lib/money-short";
