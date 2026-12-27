import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";
import { consoleRpc } from "@/lib/support";

// Customer success in the console (0971/0972): the database checks that the console person is a platform owner, or the
// support officer assigned to the institution, on every call (core.csm_*).
const core = () => (createAdminClient() as any).schema("core");

export type Health = {
  ok?: boolean; error?: string; account_id?: string;
  school?: { id: number; name: string; slug: string; plan: string | null; status: string | null; type: string | null };
  products?: { product: string; status: string }[];
  usage?: Record<string, number | string | null>;
  tickets_open?: number;
};
export async function csmHealth(email: string, schoolId: number): Promise<Health> {
  const { data } = await core().rpc("csm_account_health", { p_email: email, p_school: schoolId });
  return (data ?? { error: "Not available." }) as Health;
}

export type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: string; owner: unknown };
export async function csmIssues(email: string, schoolId: number): Promise<{ rows?: Issue[]; error?: string }> {
  const { data } = await core().rpc("csm_issues", { p_email: email, p_school: schoolId });
  return (data ?? { error: "Not available." }) as { rows?: Issue[]; error?: string };
}

export type TicketRow = { id: number; ref: string; title: string; product: string; priority: string; status: string; updated_at: string; created_at: string;
  created_by: string | null; institution: string; school_id: number | null; replies: number };
export async function csmTickets(email: string, status: string | null = null): Promise<TicketRow[]> {
  const { data } = await core().rpc("csm_ticket_list", { p_email: email, p_status: status });
  return (data ?? []) as TicketRow[];
}

export type TicketFull = { ok?: boolean; error?: string;
  ticket?: { id: number; ref: string; title: string; body: string; product: string; priority: string; status: string; context: unknown; created_at: string; created_by: string | null; school_id: number | null; institution: string };
  messages?: { id: number; by: string | null; side: "institution" | "eternity"; body: string; at: string }[] };
export async function csmTicket(email: string, id: number): Promise<TicketFull> {
  const { data } = await core().rpc("csm_ticket_get", { p_email: email, p_id: id });
  return (data ?? { error: "Ticket not found." }) as TicketFull;
}

export async function csmReply(email: string, id: number, body: string, status: string | null): Promise<{ ok?: boolean; error?: string }> {
  const { data, error } = await consoleRpc("csm_ticket_reply", { p_email: email, p_id: id, p_body: body, p_status: status });
  return error ? { error: "Could not send. Try again." } : ((data ?? { error: "Could not send." }) as { ok?: boolean; error?: string });
}

export async function csmSetStatus(email: string, id: number, status: string): Promise<{ ok?: boolean; error?: string }> {
  const { data, error } = await consoleRpc("csm_ticket_set_status", { p_email: email, p_id: id, p_status: status });
  return error ? { error: "Could not change it. Try again." } : ((data ?? { error: "Could not change it." }) as { ok?: boolean; error?: string });
}

export const PRODUCT_NAME: Record<string, string> = {
  campustwin: "CampusTwin", finance: "Finance", hr: "HR", desk: "Desk", ops: "Operations", placement: "Placement", alumni: "Alumni", other: "Other",
};
export const STATUS_NAME: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting on them", resolved: "Resolved" };

export async function csmTransferMainAdmin(email: string, account: string, newEmail: string, reason: string): Promise<{ ok?: boolean; error?: string }> {
  const { data, error } = await core().rpc("account_main_admin_transfer", { p_account: account, p_new_email: newEmail, p_reason: reason, p_actor_email: email });
  if (error) return { error: error.message.slice(0, 240) };
  return (data ?? { error: "Not available." }) as { ok?: boolean; error?: string };
}

/** The institution's own email domains (0988). Set from the console for a new institution, which has no main admin yet to do it. */
export async function csmDomains(account: string): Promise<string[]> {
  const { data } = await core().from("official_domain").select("domain").eq("account_id", account).order("domain");
  return ((data ?? []) as { domain: string }[]).map((d) => d.domain);
}
export async function csmSetDomains(email: string, account: string, domains: string[]): Promise<{ error?: string }> {
  const { data, error } = await core().rpc("official_domains_console_set", { p_account: account, p_domains: domains, p_actor_email: email });
  return error ? { error: "Could not save. Try again." } : data ? { error: String(data) } : {};
}
