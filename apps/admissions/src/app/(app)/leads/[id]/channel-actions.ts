"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { drainOutbox } from "@/lib/sender-run";
import { headers } from "next/headers";
import { serviceClient } from "@/lib/service";
import { isDemoBuild } from "@/lib/senders";
import { placeCall } from "@/lib/telephony";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/leads";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lead = (f: FormData) => { const v = str(f, "lead"); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

// A call with its length and direction (adm.log_call, 1047). The call also counts as contact and moves the follow-up.
export async function logCall(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = lead(f);
  if (!id) return { error: "Enquiry not found." };
  const direction = str(f, "direction") || "out";
  const outcome = str(f, "outcome");
  if (!outcome) return { error: "Choose the call result." };
  const min = Number(str(f, "minutes") || 0), sec = Number(str(f, "seconds") || 0);
  if (!Number.isInteger(min) || !Number.isInteger(sec) || min < 0 || sec < 0 || sec > 59 || min > 1439) return { error: "Enter the length as whole minutes and seconds (seconds 0 to 59)." };
  const p: Record<string, unknown> = { outcome, direction, duration_sec: min * 60 + sec, note: str(f, "note").slice(0, 1000) || null };
  const next = str(f, "next_follow_up_at");
  if (f.get("no_follow_up") === "on") p.clear_follow_up = true;
  else if (next) {
    const ts = fromLocalInput(next);
    if (!ts) return { error: "Choose the date and time of the next follow-up." };
    p.next_follow_up_at = ts;
  }
  const temp = str(f, "temperature");
  if (temp) p.temperature = temp;
  const { error } = await loose(ctx.db).rpc("log_call", { p_org: ctx.org.id, p_lead: id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${id}`);
  revalidatePath("/queue");
  return { ok: "Call logged." };
}

// One message: a template, or free text on a channel. It is kept in the outbox; nothing is sent from here.
export async function sendMessage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = lead(f);
  if (!id) return { error: "Enquiry not found." };
  const tpl = str(f, "template");
  if (tpl && !/^\d{1,18}$/.test(tpl)) return { error: "Choose a template." };
  const channel = str(f, "channel"), body = str(f, "body");
  if (!tpl) {
    if (!["email", "sms", "whatsapp"].includes(channel)) return { error: "Choose the channel." };
    if (body.length < 2) return { error: "Write the message." };
    if (channel === "email" && str(f, "subject").length < 2) return { error: "An email needs a subject." };
  }
  const { error } = await loose(ctx.db).rpc("send_one", {
    p_org: ctx.org.id, p_lead: id, p_template: tpl ? Number(tpl) : null, p_channel: tpl ? null : channel, p_subject: tpl ? null : str(f, "subject").slice(0, 200) || null, p_body: tpl ? null : body.slice(0, 4000),
  });
  if (error) return { error: friendly(error.message) };
  after(() => drainOutbox(1).then(() => undefined));
  revalidatePath(`/leads/${id}`);
  return { ok: "Message made. It goes through your provider if one is on (Messages, Sent and waiting)." };
}

// DPDP: the person withdrew consent. Messages stop; the record and the reason stay.
export async function optOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = lead(f);
  if (!id) return { error: "Enquiry not found." };
  const note = str(f, "note");
  if (note.length < 3) return { error: "Write how they asked (call, email, reply)." };
  const { error } = await loose(ctx.db).rpc("opt_out", { p_org: ctx.org.id, p_lead: id, p_note: note.slice(0, 150) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${id}`);
  return { ok: "Saved. No more messages will be sent." };
}

// Click-to-call through the institution's calling provider (1050): the provider rings the counsellor's own line, then the enquiry.
// A one-time ticket from the database (role, enquiry, provider and line checked there); the demo never calls.
export async function clickToCall(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = lead(f);
  if (!id) return { error: "Enquiry not found." };
  const { data: ticket, error } = await loose(ctx.db).rpc("call_ticket_start", { p_org: ctx.org.id, p_lead: id });
  if (error || !ticket) return { error: friendly(error?.message ?? "Not allowed") };
  const svc = serviceClient("adm");
  const { data } = await svc.rpc("call_ticket_load", { p_ticket: ticket });
  const k = data as { ticket_id: number; provider: string; config: Record<string, unknown>; secret: string; to: string; agent_phone: string | null; agent_ref: string | null; callback: string; demo: boolean } | null;
  if (!k) return { error: "The call could not start. Try again." };
  if (isDemoBuild() || k.demo) {
    await svc.rpc("call_ticket_done", { p_ticket_id: k.ticket_id, p_ok: false, p_note: "Demo: the demo never places calls" });
    revalidatePath(`/leads/${id}`);
    return { ok: "Demo: the call was not placed (the demo never calls)." };
  }
  const host = (await headers()).get("host") ?? "";
  const r = await placeCall({ provider: k.provider, config: k.config, secret: k.secret, to: k.to, agentPhone: k.agent_phone, agentRef: k.agent_ref, callbackUrl: `https://${host}/api/connectors/calls/${k.callback}` });
  await svc.rpc("call_ticket_done", { p_ticket_id: k.ticket_id, p_ok: r.ok, p_note: r.ok ? `ref ${r.ref}` : r.error });
  revalidatePath(`/leads/${id}`);
  return r.ok ? { ok: "Calling: your phone rings first, then the enquiry." } : { error: r.error };
}
