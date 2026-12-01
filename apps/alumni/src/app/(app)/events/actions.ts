"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/events";
import { gatewayStatus, startPayment } from "@/lib/payments";
import { createEventMeeting, moveEventMeeting, cancelEventMeeting } from "@/lib/meeting-server";
import { deleteOrQueue } from "@/lib/r2-queue";
import { issuedTo, headObject, discardIssued } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in person's own session; the database decides what is allowed (row security and functions).
// Messages here only make the answer clearer. Actions never call redirect(); they return { go }.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const money = (f: FormData, k: string) => { const s = str(f, k); return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

// ------------------------------------------------------------ members
export async function registerEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const event = num(f, "event_id"); const ticket = num(f, "ticket_id"); const guests = num(f, "guests") ?? 0;
  if (!event) return { error: "Event not found." };
  const { data, error } = await loose(ctx.db).rpc("event_register", { p_event: event, p_ticket: ticket, p_guests: guests });
  if (error) return { error: friendly(error.message) };
  const row = (data as { registration_id: number; status: string; amount_due: number }[])?.[0];
  if (row?.status === "pending_payment") {
    const gw = await gatewayStatus(ctx.org.id);
    if (!gw.on) return { error: "Online payment is not set up yet. Please contact the alumni office." };
    const pay = await startPayment({ db: ctx.db, orgId: ctx.org.id, purpose: "ticket", refId: row.registration_id, amount: 0,
      payer: { name: ctx.email ?? "Alumnus", email: ctx.email ?? undefined }, returnPath: `/events/${event}` });
    if (!pay.ok) return { error: pay.error };
    return { ok: "Taking you to the payment page.", go: pay.redirectUrl };
  }
  return done(row?.status === "waitlisted" ? "You are on the waiting list. We will tell you if a seat frees up." : "You are registered.");
}

export async function payForRegistration(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const reg = num(f, "registration_id"); const event = num(f, "event_id");
  if (!reg || !event) return { error: "Registration not found." };
  const pay = await startPayment({ db: ctx.db, orgId: ctx.org.id, purpose: "ticket", refId: reg, amount: 0, payer: { name: ctx.email ?? "Alumnus", email: ctx.email ?? undefined }, returnPath: `/events/${event}` });
  return pay.ok ? { ok: "Taking you to the payment page.", go: pay.redirectUrl } : { error: pay.error };
}

export async function cancelRegistration(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("event_cancel_registration", { p_registration: num(f, "registration_id"), p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Registration cancelled.");
}

// ------------------------------------------------------------ the office and chapter admins
function eventRow(f: FormData) {
  const starts = fromLocalInput(str(f, "starts_at")); const ends = str(f, "ends_at") ? fromLocalInput(str(f, "ends_at")) : null;
  const opens = str(f, "reg_opens_at") ? fromLocalInput(str(f, "reg_opens_at")) : null; const closes = str(f, "reg_closes_at") ? fromLocalInput(str(f, "reg_closes_at")) : null;
  const url = str(f, "online_url");
  return {
    ok: !!starts && (!str(f, "ends_at") || !!ends) && (!str(f, "reg_opens_at") || !!opens) && (!str(f, "reg_closes_at") || !!closes),
    row: {
      title: str(f, "title"), kind: str(f, "kind") || "meetup", description: str(f, "description") || null, venue: str(f, "venue") || null,
      starts_at: starts, ends_at: ends, reg_opens_at: opens, reg_closes_at: closes, capacity: num(f, "capacity"), max_guests: num(f, "max_guests") ?? 0,
      waitlist: f.get("waitlist") === "on", visibility: str(f, "visibility") || "members", chapter_id: num(f, "chapter_id"), batch_year: num(f, "batch_year"),
      status: str(f, "status") === "draft" ? "draft" : "published", ...(url ? { online_url: url, meet_provider: "own" } : {}),
    },
  };
}

export async function createEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { ok, row } = eventRow(f);
  if (!row.title) return { error: "Give the event a title." };
  if (!ok) return { error: "Check the dates and times." };
  if (row.online_url && !/^https:\/\/\S+$/.test(row.online_url)) return { error: "The online link must start with https://" };
  const { data, error } = await loose(db).from("event").insert({ org_id: org.id, ...row }).select("id").single();
  if (error) return { error: friendly(error.message) };
  const meet = str(f, "meet");
  let warn = "";
  if (!row.online_url && (meet === "google" || meet === "teams")) { const w = await createEventMeeting(loose(db), data.id, meet); if (w) warn = ` The video link could not be made: ${w}`; }
  return done(`Event created.${warn}`, `/office/events/${data.id}`);
}

export async function updateEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id"); const { ok, row } = eventRow(f);
  if (!id) return { error: "Event not found." };
  if (!row.title) return { error: "Give the event a title." };
  if (!ok) return { error: "Check the dates and times." };
  if (row.online_url && !/^https:\/\/\S+$/.test(row.online_url)) return { error: "The online link must start with https://" };
  const { data: before } = await loose(db).from("event").select("starts_at, meet_provider").eq("id", id).maybeSingle();
  const { error } = await loose(db).from("event").update(row).eq("org_id", org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  let warn = "";
  if (before && row.starts_at && before.starts_at !== row.starts_at && !row.online_url) { const w = await moveEventMeeting(loose(db), id); if (w) warn = ` The calendar time was not updated: ${w}`; }
  return done(`Event saved.${warn}`);
}

export async function makeMeeting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = num(f, "id"); const p = str(f, "provider");
  if (!id || (p !== "google" && p !== "teams")) return { error: "Choose Google Meet or Microsoft Teams." };
  const w = await createEventMeeting(loose(db), id, p);
  return w ? { error: w } : done("The video link is ready.");
}

export async function cancelEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  if (!id) return { error: "Event not found." };
  const { error } = await loose(db).from("event").update({ status: "cancelled" }).eq("org_id", org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  await cancelEventMeeting(loose(db), id);
  return done("Event cancelled.");
}

export async function saveTicketType(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const event = num(f, "event_id"); const id = num(f, "id"); const price = money(f, "price") ?? 0;
  if (!event || !str(f, "name")) return { error: "Name the ticket." };
  const sale = str(f, "sale_ends_at") ? fromLocalInput(str(f, "sale_ends_at")) : null;
  const row = { name: str(f, "name"), price, qty: num(f, "qty"), member_only: f.get("member_only") === "on", sale_ends_at: sale, active: f.get("active") !== "off", position: num(f, "position") ?? 0 };
  const q = id ? loose(db).from("ticket_type").update(row).eq("org_id", org.id).eq("id", id) : loose(db).from("ticket_type").insert({ org_id: org.id, event_id: event, ...row });
  const { error } = await q;
  return error ? { error: friendly(error.message) } : done("Ticket saved.");
}

export async function deleteTicketType(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("ticket_type").delete().eq("org_id", org.id).eq("id", num(f, "id") ?? -1);
  return error ? { error: "This ticket has registrations. Switch it off instead." } : done("Ticket removed.");
}

export async function addCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const event = num(f, "event_id"); const member = num(f, "member_id");
  if (!event || !member) return { error: "Enter the alumnus number (from Alumni records)." };
  const { error } = await loose(db).from("event_committee").upsert({ org_id: org.id, event_id: event, member_id: member, role: str(f, "role") || "Member" });
  return error ? { error: "That alumnus was not found." } : done("Added to the committee.");
}
export async function removeCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("event_committee").delete().eq("org_id", org.id).eq("event_id", num(f, "event_id") ?? -1).eq("member_id", num(f, "member_id") ?? -1);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

export async function saveCommunitySettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  let paid = f.get("paid_tickets") === "on";
  if (paid && !(await gatewayStatus(org.id)).on) paid = false;
  const { error } = await loose(db).from("community_setting").upsert({
    org_id: org.id, paid_tickets: paid, guest_registration: f.get("guest_registration") === "on", jobs_auto_approve: f.get("jobs_auto_approve") === "on",
    mentoring_on: f.get("mentoring_on") === "on", updated_at: new Date().toISOString(),
  });
  if (error) return { error: friendly(error.message) };
  return done(paid === (f.get("paid_tickets") === "on") ? "Settings saved." : "Saved. Paid tickets stay off until online payment is set up (Giving, Gateway).");
}

export async function checkIn(event: number, token: string | null, registration: number | null, undo = false) {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("event_checkin", { p_event: event, p_token: token, p_registration: registration, p_undo: undo });
  if (error) return { ok: false, message: friendly(error.message) } as { ok: boolean; message: string; name?: string; batch?: number; seats?: number; ticket?: string; already?: boolean; undone?: boolean };
  return data as { ok: boolean; message: string; name?: string; batch?: number; seats?: number; ticket?: string; already?: boolean; undone?: boolean };
}
export async function checkInSearch(event: number, q: string) {
  const { db } = await getCtx();
  const { data } = await loose(db).rpc("event_checkin_search", { p_event: event, p_q: q.slice(0, 80) || null, p_limit: 30 });
  return (data ?? []) as { registration_id: number; name: string; batch_year: number | null; ticket: string | null; seats: number; checked_in_at: string | null }[];
}

// ------------------------------------------------------------ event photo album (private files, moderated)
export async function saveEventPhoto(key: string, mime: string, size: number, extra: string): Promise<ActionResult> {
  const { db, org, userId } = await getCtx();
  const event = Number(extra);
  const bad = async (m: string): Promise<ActionResult> => ({ error: m + (await discardIssued(key, userId)) });
  if (!(event > 0) || !(await issuedTo(key, userId)) || !key.startsWith(`alumni/${org.id}/album/event/${event}/`)) return { error: "This upload is not valid. Try again." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(head.contentType)) return bad("The photo must be a JPEG, PNG or WebP image up to 5 MB.");
  const { error } = await loose(db).rpc("event_photo_add", { p_event: event, p_key: key, p_caption: null });
  if (error) return bad(friendly(error.message));
  return done("Photo added. It shows once the organisers approve it.");
}
export async function photoAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id"); const a = str(f, "action");
  if (!id) return { error: "Photo not found." };
  if (a === "remove") {
    const { data, error } = await loose(db).rpc("event_photo_remove", { p_id: id });
    if (error) return { error: friendly(error.message) };
    await deleteOrQueue(db, org.id, data as string | null);
    return done("Photo removed.");
  }
  const { error } = await loose(db).rpc("event_photo_action", { p_id: id, p_action: a, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Done.");
}
