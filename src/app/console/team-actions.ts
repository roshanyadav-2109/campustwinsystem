"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { consoleRpc, consoleState, getConsoleUser } from "@/lib/support";

// The console team (1001). Every call goes to a core.console_* function that checks the person's permissions itself
// (Owner / Admin manage the team, only an Owner touches Owners and the allowed domains) and writes the activity log, with
// this request's IP and device (1002).
export type TeamResult = { ok: boolean; message: string } | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const list = (v: string) => v.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
type Res = { ok?: boolean; error?: string; warning?: string | null; leads?: number; institutions?: number; sessions_ended?: number; outside?: string[] };

async function call(fn: string, args: Record<string, unknown>): Promise<Res> {
  const u = await getConsoleUser();
  if (!u) return { error: "Sign in again." };
  const { data, error } = await consoleRpc<Res>(fn, { p_email: u.email, ...args });
  if (error) return { error: "That did not go through. Try again." };
  return data ?? { error: "Not available." };
}

export async function inviteMember(_p: TeamResult, f: FormData): Promise<TeamResult> {
  const limit = str(f, "discount_limit");
  const r = await call("console_invite", { p_in: {
    email: str(f, "email").toLowerCase(), name: str(f, "name"), roles: f.getAll("roles").map(String),
    discount_limit: limit === "" ? null : limit, regions: list(str(f, "regions")), assign: f.getAll("assign").map(String).filter(Boolean),
  } });
  if (r.error) return { ok: false, message: r.error };
  revalidatePath("/console/team");
  return { ok: true, message: `Invited. They sign in at the console with ${str(f, "email")} and accept within 7 days.${r.warning ? ` ${r.warning}` : ""}` };
}

export async function cancelInvite(f: FormData): Promise<void> {
  await call("console_invite_revoke", { p_id: Number(f.get("id")) || 0 });
  revalidatePath("/console/team");
}

/** The signed-in person accepts the invite sent to their own email (they are not a member yet). */
export async function acceptInvite(id: number): Promise<{ ok: boolean; error?: string }> {
  const s = await consoleState();
  if (s.state !== "none") return { ok: false, error: s.state === "out" ? "Sign in again." : "You are already on the team." };
  const { data, error } = await consoleRpc<Res>("console_invite_accept", { p_email: s.email, p_id: id });
  if (error || !data?.ok) return { ok: false, error: data?.error ?? "That did not go through. Try again." };
  revalidatePath("/console", "layout");
  return { ok: true };
}

export async function saveMember(_p: TeamResult, f: FormData): Promise<TeamResult> {
  const id = Number(f.get("id")) || 0;
  const limit = str(f, "discount_limit");
  const r = await call("console_member_save", { p_id: id, p_in: {
    name: str(f, "name"), roles: f.getAll("roles").map(String), discount_limit: limit === "" ? null : limit, regions: list(str(f, "regions")),
  } });
  if (r.error) return { ok: false, message: r.error };
  revalidatePath("/console/team", "layout");
  return { ok: true, message: "Saved. The new roles apply from their next click." };
}

export async function assignInstitution(f: FormData): Promise<void> {
  const id = Number(f.get("id")) || 0;
  await call("console_member_assign", { p_id: id, p_target: str(f, "target"), p_on: str(f, "on") !== "0" });
  revalidatePath(`/console/team/${id}`);
}

export async function removeMember(_p: TeamResult, f: FormData): Promise<TeamResult> {
  const id = Number(f.get("id")) || 0;
  const to = Number(f.get("to")) || null;
  const r = await call("console_member_remove", { p_id: id, p_to: to, p_note: str(f, "note") });
  if (r.error) return { ok: false, message: r.error };
  revalidatePath("/console/team", "layout");
  redirect(`/console/team?removed=${id}&leads=${r.leads ?? 0}&inst=${r.institutions ?? 0}&sessions=${r.sessions_ended ?? 0}`);
}

export async function saveDomains(_p: TeamResult, f: FormData): Promise<TeamResult> {
  const r = await call("console_settings_set", { p_domains: list(str(f, "domains").toLowerCase()) });
  if (r.error) return { ok: false, message: r.error };
  revalidatePath("/console/team", "layout");
  const out = r.outside ?? [];
  return { ok: true, message: out.length ? `Saved. Already on the team outside these domains (they keep working, break-glass Owners among them): ${out.join(", ")}.` : "Saved." };
}
