"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/leads";
import type { ActionResult } from "@/components/action-form";

// Events (1055). The database checks who may do each thing.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData, k: string) => { const v = str(f, k); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

export async function saveEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const starts = fromLocalInput(str(f, "starts_at"));
  if (!starts) return { error: "Enter the date and time." };
  const endRaw = str(f, "ends_at"), ends = endRaw ? fromLocalInput(endRaw) : null;
  const link = str(f, "online_link");
  if (link && !/^https:\/\/\S{3,400}$/.test(link)) return { error: "The online link must start with https://" };
  const p = { id: idOf(f, "id"), kind: str(f, "kind"), title: str(f, "title"), about: str(f, "about"), starts_at: starts, ends_at: ends, online_link: link, venue: str(f, "venue"),
    capacity: str(f, "capacity"), programme_id: str(f, "programme_id"), source_id: str(f, "source_id"), confirm_template_id: str(f, "confirm_template_id"),
    remind_template_id: str(f, "remind_template_id"), remind_hours: f.getAll("remind_hours").map(Number), is_open: f.get("is_open") === "on" };
  if (p.title.length < 2) return { error: "Name the event." };
  const { data, error } = await loose(ctx.db).rpc("save_event", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/events");
  return p.id ? { ok: "Saved." } : { ok: "Event added.", go: `/events/${data}` };
}

export async function markReg(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const reg = idOf(f, "reg"), ev = idOf(f, "event");
  if (!reg) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("event_mark", { p_org: ctx.org.id, p_reg: reg, p_status: str(f, "status") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${ev}`);
  return { ok: "Saved." };
}

// Add an existing enquiry by its number (ENQ number shown on the enquiry page)
export async function addToEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const ev = idOf(f, "event");
  const no = str(f, "lead_no").toUpperCase();
  if (!ev || no.length < 3) return { error: "Type the enquiry number." };
  const { data: l } = await loose(ctx.db).from("lead").select("id").eq("org_id", ctx.org.id).eq("lead_no", no).maybeSingle();
  if (!l) return { error: "No enquiry with that number." };
  const { error } = await loose(ctx.db).rpc("event_add_lead", { p_org: ctx.org.id, p_event: ev, p_lead: (l as { id: number }).id });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${ev}`);
  return { ok: "Added to the event." };
}
