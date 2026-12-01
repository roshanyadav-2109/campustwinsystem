import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";

// Small lookups the queue screens share (names for ids), read through the signed-in person's session.
export async function lookups(ctx: Ctx) {
  const db = loose(ctx.db);
  const [{ data: ty }, { data: tm }, { data: mine }, agents] = await Promise.all([
    db.from("ticket_type").select("id, name, active, form_id").eq("org_id", ctx.org.id).order("sort").order("name"),
    db.from("team_unit").select("id, name, active, lead_user").eq("org_id", ctx.org.id).order("name"),
    db.from("team_member").select("team_id").eq("org_id", ctx.org.id).eq("user_id", ctx.userId),
    agentMap(ctx.db, ctx.org.id),
  ]);
  const types = (ty ?? []) as { id: number; name: string; active: boolean; form_id: number | null }[];
  const teams = (tm ?? []) as { id: number; name: string; active: boolean; lead_user: string | null }[];
  return {
    types, teams, agents, myTeams: ((mine ?? []) as { team_id: number }[]).map((m) => m.team_id),
    typeNames: new Map(types.map((t) => [t.id, t.name])), teamNames: new Map(teams.map((t) => [t.id, t.name])),
  };
}

export type Counts = { all_open: number; mine: number; unassigned: number; my_teams: number; replied: number; waiting: number; on_hold: number; overdue: number; resolved_recent: number };
export async function counts(ctx: Ctx): Promise<Counts> {
  const { data } = await loose(ctx.db).rpc("queue_counts", { p_org: ctx.org.id });
  return { all_open: 0, mine: 0, unassigned: 0, my_teams: 0, replied: 0, waiting: 0, on_hold: 0, overdue: 0, resolved_recent: 0, ...(data ?? {}) };
}
