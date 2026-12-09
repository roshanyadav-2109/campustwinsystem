"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Student and parent grievances from CampusTwin (0905). Every change goes through the database functions, which check the
// desk admin themselves.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/settings", "layout"); return { ok }; };
const EDITIONS = ["school", "college", "university"];

async function admin() {
  const ctx = await getCtx();
  if (!ctx.isDeskAdmin && !ctx.isAdmin) throw new Error("Only a desk admin can change this.");
  return { ctx, db: loose(ctx.db) };
}
const run = async (fn: () => Promise<ActionResult>): Promise<ActionResult> => { try { return await fn(); } catch (e) { return { error: friendly(e instanceof Error ? e.message : null) }; } };

export async function installGrievances(): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { data, error } = await db.rpc("grievance_install", { p_org: ctx.org.id });
    if (error) return { error: friendly(error.message) };
    const r = data as { teams: number; committees: number; types: number };
    return done(r.types || r.teams || r.committees ? `Added ${r.types} grievance types, ${r.teams} teams and ${r.committees} committees.` : "Everything in the ready-made set is already here.");
  });
}

export async function saveGrievanceSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { error } = await db.rpc("grievance_settings_set", { p_org: ctx.org.id, p_parents_higher_ed: f.get("parents_higher_ed") === "on" });
    return error ? { error: friendly(error.message) } : done("Saved.");
  });
}

// levels 2 to 5 of one edition; an empty choice removes the level
export async function saveChain(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const edition = str(f, "edition");
    if (!EDITIONS.includes(edition)) return { error: "Choose school, college or university." };
    for (const level of [2, 3, 4, 5]) {
      const team = str(f, `level_${level}`);
      const { error } = await db.rpc("grievance_chain_set", { p_org: ctx.org.id, p_edition: edition, p_level: level, p_team: /^\d+$/.test(team) ? Number(team) : null });
      if (error) return { error: friendly(error.message) };
    }
    return done("Saved.");
  });
}
