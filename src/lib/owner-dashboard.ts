import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";

// Owner dashboard (migration 1023): one read; the database checks owner.dash itself.
export type Dash = {
  ok?: boolean; error?: string; from: string; to: string;
  funnel: { leads: number; new: number; contacted: number; demo_done: number; quote_sent: number; won: number; lost: number; quoted: number; lost_reasons: { reason: string; n: number }[] };
  quotes: { total: number; value: number; sent: number; accepted: number; accepted_value: number; lost: number; draft: number };
  revenue: { invoiced: number; collected: number; pending: number; pending_cheques: number; cheques_count: number; outstanding: number; overdue: number; months: { month: string; invoiced: number; collected: number }[] };
  customers: { total: number; live: number; restricted: number; won_in_period: number };
  renewals: { customer_id: number; customer: string; renewal_on: string; days: number; value: number | null }[];
  at_risk: { kind: string; id: number; name: string; score: number; reasons: string[] }[];
  health_day: string | null;
  team: { id: number; name: string; email: string; roles: string[]; last_seen: string | null; actions: number; leads: number; leads_owned: number; won: number; won_value: number;
    quotes_sent: number; payments: number; ticket_replies: number; onboarding_done: number }[];
};
export async function dashboard(email: string, from: string | null, to: string | null): Promise<Dash> {
  const { data, error } = await (createAdminClient() as any).schema("core").rpc("console_owner_dashboard", { p_email: email, p_from: from, p_to: to });
  if (error) return { error: String(error.message).slice(0, 240) } as Dash;
  return data as Dash;
}
