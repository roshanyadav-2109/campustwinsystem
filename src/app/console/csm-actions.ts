"use server";
import { revalidatePath } from "next/cache";
import { getConsoleUser } from "@/lib/support";
import { csmReply, csmSetStatus } from "@/lib/csm";

// Tickets from institutions (0972): the Eternity side answers and moves them. The database lets a platform owner answer
// any ticket and a support officer only those of institutions assigned to them.
const STATUSES = ["open", "in_progress", "waiting", "resolved"];

export async function answerTicket(id: number, body: string, status: string | null): Promise<{ ok: boolean; error?: string }> {
  const u = await getConsoleUser();
  if (!u) return { ok: false, error: "Not allowed." };
  if (!body.trim()) return { ok: false, error: "Write a reply." };
  if (status && !STATUSES.includes(status)) return { ok: false, error: "Unknown status." };
  const r = await csmReply(u.email, id, body.slice(0, 8000), status || null);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}

export async function moveTicket(id: number, status: string): Promise<{ ok: boolean; error?: string }> {
  const u = await getConsoleUser();
  if (!u) return { ok: false, error: "Not allowed." };
  if (!STATUSES.includes(status)) return { ok: false, error: "Unknown status." };
  const r = await csmSetStatus(u.email, id, status);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console", "layout");
  return { ok: true };
}
