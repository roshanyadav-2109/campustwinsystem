import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// The head of the institution's overview (0249 management_overview): one database call that reads the whole
// institution, so one answer is kept for a minute per institution in this server copy. Only an answer the
// database actually gave is kept; anyone it refuses gets null and nothing is stored.
export type ManagementOverview = {
  students: number;
  enrolment: { year: string; students: number }[];
  fees: { collected_month: number; collected_year: number; billed_year: number;
    ageing: { not_due: number; d0_30: number; d31_60: number; d61_90: number; d90_plus: number } };
  attendance_30d: number | null;
  results: { average_pct: number | null; below_35_pct: number | null } | null;
  admissions: Record<string, number>;
  activity: { at: string; who: string | null; action: string; what: string; label: string | null }[];
  campuses: { name: string; students: number; attendance_30d: number | null; collected_month: number }[] | null;
};

const kept = new Map<string, { at: number; value: ManagementOverview }>();

export async function getManagementOverview(): Promise<ManagementOverview | null> {
  const session = await getSession();
  if (!session) return null;
  const key = `${session.schoolId}:${session.accessTypes.includes("governing") || session.accessTypes.includes("head") ? "u" : "c"}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("management_overview" as never);
  if (error || !data) return null;
  const value = data as unknown as ManagementOverview;
  kept.set(key, { at: Date.now(), value });
  if (kept.size > 200) kept.delete(kept.keys().next().value as string);
  return value;
}

export async function getOwnerSettings(): Promise<{ settings: boolean; payments: boolean; management_here: boolean; title: string; finance_here?: boolean; finance_names?: string | null }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_owner_settings" as never);
  return (data as unknown as { settings: boolean; payments: boolean; management_here: boolean; title: string; finance_here?: boolean; finance_names?: string | null } | null)
    ?? { settings: false, payments: false, management_here: false, title: "Management" };
}
