import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";

// Reading the console team (1001). The database checks the person on every call (core.console_*).
const core = () => (createAdminClient() as any).schema("core");

export type Member = {
  id: number; email: string; name: string; status: "active" | "removed"; break_glass: boolean; discount_limit: number | null; regions: string[];
  officer_id: number | null; added_by: string; created_at: string; removed_at: string | null; removed_by: string | null; removed_note: string | null;
  last_seen_at: string | null; handed_to: string | null; roles: string[]; assigned: { id: number; target: string; name: string }[]; open_leads: number; leads: number;
};
export type Invite = { id: number; email: string; name: string; roles: string[]; discount_limit: number | null; assign: string[]; expires_at: string; expired: boolean; invited_by: string; created_at: string };
export type RoleRow = { code: string; label: string; about: string; perms: string[] };
export type Team = { ok?: boolean; error?: string; members?: Member[]; invites?: Invite[]; roles?: RoleRow[]; allowed_domains?: string[]; owners?: number; can_owners?: boolean; can_settings?: boolean };
export type Activity = { at: string; by: string; name: string | null; roles: string[]; area: string; action: string; target: string | null; detail: unknown; ok: boolean; ip: string | null; device: string | null };

export async function team(email: string): Promise<Team> {
  const { data, error } = await core().rpc("console_team", { p_email: email });
  return error ? { error: "Not available." } : ((data ?? { error: "Not available." }) as Team);
}

export async function member(email: string, id: number): Promise<{ ok?: boolean; error?: string; member?: Member; activity?: Omit<Activity, "by" | "name" | "roles" | "detail">[]; takers?: { id: number; name: string; roles: string[] }[] }> {
  const { data, error } = await core().rpc("console_member_get", { p_email: email, p_id: id });
  return error ? { error: "Not available." } : (data ?? { error: "Not found." });
}

export async function activity(email: string, f: { q?: string; area?: string; actor?: string; from?: string; to?: string }): Promise<{ ok?: boolean; error?: string; rows?: Activity[] }> {
  const { data, error } = await core().rpc("console_activity", {
    p_email: email, p_q: f.q || null, p_area: f.area || null, p_actor: f.actor || null,
    p_from: /^\d{4}-\d{2}-\d{2}$/.test(f.from ?? "") ? f.from : null, p_to: /^\d{4}-\d{2}-\d{2}$/.test(f.to ?? "") ? f.to : null, p_limit: 300,
  });
  return error ? { error: "Not available." } : (data ?? { error: "Not available." });
}

/** Institutions to assign: "u:<id>" a university (all its campuses), "s:<id>" a school or campus. */
export async function assignTargets(): Promise<{ v: string; l: string }[]> {
  const admin = createAdminClient();
  const [{ data: schools }, { data: unis }] = await Promise.all([
    admin.from("school").select("id, name, university_id").order("name"),
    admin.from("university").select("id, name").order("name"),
  ]);
  return [
    ...(unis ?? []).map((u) => ({ v: `u:${u.id}`, l: `${u.name} (all campuses)` })),
    ...(schools ?? []).filter((s) => !s.university_id).map((s) => ({ v: `s:${s.id}`, l: s.name })),
    ...(schools ?? []).filter((s) => s.university_id).map((s) => ({ v: `s:${s.id}`, l: `${s.name} (campus)` })),
  ];
}

const IST = 5.5 * 3600_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
