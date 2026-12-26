"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { itRpc } from "@/lib/it";
import type { ActionResult } from "@/components/action-form";

// Tickets to Eternity (0972). The database decides who may (core.it_access: the IT coordinator, the head, the main admin
// or an owner login); these only pass the form on.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData) => { const n = Number(str(f, "id")); return Number.isSafeInteger(n) && n > 0 ? n : null; };

export async function newTicket(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const title = str(f, "title"), body = str(f, "body");
  if (title.length < 3) return { error: "Write a short title." };
  if (!body) return { error: "Say what is wrong." };
  let context: unknown = null;
  const raw = str(f, "context");
  if (raw) { try { context = JSON.parse(raw); } catch { context = null; } }
  const r = await itRpc<{ id: number; ref: string }>(ctx, "it_ticket_new", {
    p_org: ctx.org.id, p_title: title.slice(0, 200), p_body: body.slice(0, 8000), p_product: str(f, "product") || "desk",
    p_priority: str(f, "priority") || "normal", p_context: context, p_idem: str(f, "idem") || null,
  });
  if (r.missing) return { error: "You cannot write to Eternity from here yet." };
  if (r.error || !r.data) return { error: r.error ?? "Your question could not be sent. Try again." };
  revalidatePath("/it", "layout");
  return { ok: `Sent. Its number is ${r.data.ref}.`, go: `/it/tickets/${r.data.id}` };
}

export async function replyTicket(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f), body = str(f, "body");
  if (!id) return { error: "This question is no longer here." };
  if (!body) return { error: "Write a reply." };
  const r = await itRpc(ctx, "it_ticket_reply", { p_org: ctx.org.id, p_id: id, p_body: body.slice(0, 8000) });
  if (r.missing) return { error: "You cannot write to Eternity from here yet." };
  if (r.error) return { error: r.error };
  revalidatePath(`/it/tickets/${id}`);
  return { ok: "Reply sent." };
}

export async function setTicketStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f), status = str(f, "status");
  if (!id || !["resolved", "open"].includes(status)) return { error: "This question is no longer here." };
  const r = await itRpc(ctx, "it_ticket_set_status", { p_org: ctx.org.id, p_id: id, p_status: status });
  if (r.missing) return { error: "You cannot write to Eternity from here yet." };
  if (r.error) return { error: r.error };
  revalidatePath("/it", "layout");
  return { ok: status === "resolved" ? "Marked resolved." : "Opened again." };
}
