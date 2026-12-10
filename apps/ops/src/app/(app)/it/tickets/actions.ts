"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx as getItCtx } from "@/lib/context";
import { itRpc, IT_PRODUCT, TICKET_PRODUCTS, PRIORITIES } from "@/lib/it";
import type { ActionResult } from "@/components/action-form";

// Tickets to Eternity (public.it_ticket_*, 0972). The database decides who may (coordinator, head, main admin, owner login).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const NOT_YET = "Tickets are not available yet. Try again later.";

export async function newTicket(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getItCtx();
  const title = str(f, "title"), body = str(f, "body");
  const product = TICKET_PRODUCTS.some(([p]) => p === str(f, "product")) ? str(f, "product") : IT_PRODUCT;
  const priority = PRIORITIES.some(([p]) => p === str(f, "priority")) ? str(f, "priority") : "normal";
  if (title.length < 3 || title.length > 200) return { error: "Write a short title (3 to 200 letters)." };
  if (body.length < 3 || body.length > 5000) return { error: "Say what happened (up to 5000 letters)." };
  let context: unknown = {};
  try { context = str(f, "context") ? JSON.parse(str(f, "context")) : {}; } catch { context = {}; }
  const r = await itRpc<{ id: number; ref: string }>(ctx, "it_ticket_new", {
    p_org: ctx.orgId, p_title: title, p_body: body, p_product: product, p_priority: priority, p_context: context, p_idem: str(f, "idem").slice(0, 80) || null,
  });
  if (r.missing) return { error: NOT_YET };
  if (r.error || !r.data) return { error: r.error ?? "The ticket could not be sent. Try again." };
  revalidatePath("/it/tickets");
  return { ok: `Ticket ${r.data.ref} sent.`, go: `/it/tickets/${r.data.id}` };
}

export async function replyTicket(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getItCtx();
  const id = idOf(str(f, "id")), body = str(f, "body");
  if (!id) return { error: "Ticket not found." };
  if (body.length < 1 || body.length > 5000) return { error: "Write a reply (up to 5000 letters)." };
  const r = await itRpc(ctx, "it_ticket_reply", { p_org: ctx.orgId, p_id: id, p_body: body });
  if (r.missing) return { error: NOT_YET };
  if (r.error) return { error: r.error };
  revalidatePath(`/it/tickets/${id}`);
  return { ok: "Reply sent." };
}

export async function setTicketStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getItCtx();
  const id = idOf(str(f, "id")), status = str(f, "status");
  if (!id || !["resolved", "open"].includes(status)) return { error: "Ticket not found." };
  const r = await itRpc(ctx, "it_ticket_set_status", { p_org: ctx.orgId, p_id: id, p_status: status });
  if (r.missing) return { error: NOT_YET };
  if (r.error) return { error: r.error };
  revalidatePath(`/it/tickets/${id}`);
  return { ok: status === "resolved" ? "Marked resolved." : "Reopened." };
}
