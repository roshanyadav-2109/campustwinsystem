"use server";
import { revalidatePath } from "next/cache";
import { can, gate, getConsoleUser } from "@/lib/support";
import { csmHealth, csmReply, csmSetDomains, csmSetStatus, csmTransferMainAdmin } from "@/lib/csm";

// Tickets from institutions (0972): the Eternity side answers and moves them. The database lets a platform owner answer
// any ticket and a support officer only those of institutions assigned to them.
const STATUSES = ["open", "in_progress", "waiting", "resolved"];

export async function answerTicket(id: number, body: string, status: string | null): Promise<{ ok: boolean; error?: string }> {
  const u = await getConsoleUser();
  if (!u || !can(u, "tickets.all", "tickets.assigned")) return { ok: false, error: "Not allowed." };
  if (!body.trim()) return { ok: false, error: "Write a reply." };
  if (status && !STATUSES.includes(status)) return { ok: false, error: "Unknown status." };
  const r = await csmReply(u.email, id, body.slice(0, 8000), status || null);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}

export async function moveTicket(id: number, status: string): Promise<{ ok: boolean; error?: string }> {
  const u = await getConsoleUser();
  if (!u || !can(u, "tickets.all", "tickets.assigned")) return { ok: false, error: "Not allowed." };
  if (!STATUSES.includes(status)) return { ok: false, error: "Unknown status." };
  const r = await csmSetStatus(u.email, id, status);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}

// The institution's own email domains, set from the console: a new institution has no main admin who could add them, and the main
// admin can only be named on one of them. The institution must be one this person looks after (csm_account_health checks it).
export async function saveInstitutionDomains(school: number, text: string): Promise<{ ok: boolean; error?: string }> {
  const list = String(text ?? "").split(/[\s,;]+/).map((d) => d.trim()).filter(Boolean);
  const u = await gate(["inst.all", "inst.assigned"], "institutions", "set email domains", String(school), { domains: list.slice(0, 50) });
  if (!u) return { ok: false, error: "Not allowed." };
  const h = await csmHealth(u.email, Number(school));
  if (!h.account_id) return { ok: false, error: h.error ?? "Not available." };
  if (!list.length) return { ok: false, error: "Enter a domain like school.edu.in, or a complete address like school@gmail.com." };
  const r = await csmSetDomains(u.email, h.account_id, list);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}

// Customer success moves the main admin role of an assigned institution (0992). The database checks the assignment, the
// reason, the official email domain, writes the logs and sends the notices.
export async function transferMainAdmin(account: string, email: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const u = await gate(["inst.all", "inst.assigned"], "institutions", "moved main admin", account, { to: email });
  if (!u) return { ok: false, error: "Not allowed." };
  if (!/^[0-9a-f-]{36}$/i.test(account)) return { ok: false, error: "Unknown institution." };
  if (!email.trim()) return { ok: false, error: "Enter the new main admin's email." };
  if (reason.trim().length < 5) return { ok: false, error: "Give the reason." };
  const r = await csmTransferMainAdmin(u.email, account, email.trim(), reason.trim().slice(0, 500));
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}
