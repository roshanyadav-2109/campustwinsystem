import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The admission session on the screen (2027-28). Everyone in the office may look at an earlier one; the choice goes with every data call
// (lib/supabase.ts) and adm._current_cycle (1166) answers with it, so every list and report follows. New enquiries always go in the running one.
export const SESSION_COOKIE = "adm_session";
export type Session = { id: number; name: string; opens_on: string | null; closes_on: string | null; running: boolean; locked: boolean; shown: boolean };
export const sessionsOf = cache(async (ctx: Ctx): Promise<Session[]> => ((await loose(ctx.db).rpc("sessions", { p_org: ctx.org.id })).data ?? []) as Session[]);
export const sessionOf = async (ctx: Ctx) => (await sessionsOf(ctx)).find((s) => s.shown) ?? null;
