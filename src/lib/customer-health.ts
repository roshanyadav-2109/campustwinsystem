import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";

// Customer health (migration 1022): a daily snapshot per institution, worked out in the database. The database checks
// cust.health and the person's assigned institutions itself. Reading only.
const core = () => (createAdminClient() as any).schema("core");
async function read<T>(fn: string, args: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await core().rpc(fn, args);
  if (error) return { error: String(error.message).slice(0, 240) } as T & { error?: string };
  return (data ?? { error: "Not available." }) as T & { error?: string };
}

export type Signals = {
  staff: number; staff_in: number; families: number; families_in: number; section_days_marked: number; section_days: number; marks: number; students: number;
  campuses: number; overdue: number; overdue_days: number; restricted: boolean; tickets_open: number; tickets_urgent: number;
  onboarding: string | null; onboarding_pct: number | null; onboarding_late: number | null; onboarding_blockers: number | null; live_days: number | null;
  staff_rate: number; attendance_rate: number; family_rate: number;
};
export type Parts = { staff: number; attendance: number; families: number; marks: number; payments: number; tickets: number };
export type HealthRow = { kind: "school" | "university"; id: number; name: string; customer_id: number | null; score: number; at_risk: boolean; reasons: string[]; signals: Signals; parts: Parts; was: number | null };

export const list = (email: string) => read<{ ok?: boolean; day?: string; computed_at?: string; rows?: HealthRow[] }>("health_list", { p_email: email });
export const get = (email: string, kind: string, id: number) =>
  read<{ ok?: boolean; latest?: { day: string; name: string; score: number; at_risk: boolean; reasons: string[]; signals: Signals; parts: Parts; customer_id: number | null; computed_at: string };
         history?: { day: string; score: number; at_risk: boolean }[] }>("health_get", { p_email: email, p_kind: kind, p_unit: id });

export const PARTS: { key: keyof Parts; label: string; max: number }[] = [
  { key: "staff", label: "Staff active", max: 25 }, { key: "attendance", label: "Attendance marked", max: 25 }, { key: "families", label: "Families signing in", max: 20 },
  { key: "marks", label: "Marks entered", max: 10 }, { key: "payments", label: "Payments", max: 10 }, { key: "tickets", label: "Tickets", max: 10 },
];
