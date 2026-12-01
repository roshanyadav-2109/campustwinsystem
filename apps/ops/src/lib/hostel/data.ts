/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { cache } from "react";
import { requireArea, writesArea, type OpsCtx } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Hostel pages (package B). Every list comes from a 0315 function that checks the person's units itself: hostel staff
// see their whole hostel, block staff only their block, viewers read only. These values only shape the screens.

export type HostelRow = {
  hostel_id: number; unit_id: number; name: string; kind: string; warden: string | null; my_level: "head" | "staff" | "viewer" | "block";
  rooms: number; beds: number; taken: number; pending_passes: number; out_now: number; late_now: number; open_complaints: number;
};
export type Block = { unit_id: number; name: string; rooms: number; mine: boolean };
export type HostelScope = {
  ctx: OpsCtx; ldb: Loose; hostels: HostelRow[]; hostel: HostelRow | null; blocks: Block[];
  /** Block chosen (block staff always have one); null = the whole hostel. */
  block: number | null;
  /** May act (not only read) in the chosen hostel or block. */
  canAct: boolean;
  /** Runs the hostel (head level): rooms and beds layout. */
  isHead: boolean;
  /** Query string that keeps the chosen hostel and block. */
  qs: string;
};

export const HOSTEL_KIND: Record<string, string> = { boys: "Boys", girls: "Girls", mixed: "Mixed" };

export const getHostels = cache(async (ctx: OpsCtx): Promise<HostelRow[]> => {
  const { data } = await loose(ctx.db).rpc("ops_hostel_list");
  return ((data ?? []) as any[]).map((r) => ({ ...r, hostel_id: Number(r.hostel_id), unit_id: Number(r.unit_id) }));
});

// The hostel (and block) a page works on, from ?h= and ?b=, defaulting to the first one the person sees.
export async function hostelScope(sp: { h?: string; b?: string }): Promise<HostelScope> {
  const ctx = await requireArea("hostel");
  const ldb = loose(ctx.db);
  const hostels = await getHostels(ctx);
  const hostel = hostels.find((h) => String(h.hostel_id) === sp.h) ?? hostels[0] ?? null;
  let blocks: Block[] = [];
  if (hostel) {
    const { data } = await ldb.rpc("ops_hostel_blocks", { p_hostel: hostel.hostel_id });
    blocks = ((data ?? []) as any[]).map((b) => ({ unit_id: Number(b.unit_id), name: b.name, rooms: Number(b.rooms), mine: !!b.mine }));
  }
  const wholeHostel = hostel && hostel.my_level !== "block";
  const asked = blocks.find((b) => String(b.unit_id) === sp.b && b.mine);
  const block = asked ? asked.unit_id : wholeHostel ? null : blocks.find((b) => b.mine)?.unit_id ?? null;
  const blockUnit = block ? ctx.units.find((u) => u.id === block) : null;
  const canAct = !!hostel && writesArea(ctx, "hostel") && (hostel.my_level === "head" || hostel.my_level === "staff" || (!!blockUnit && blockUnit.myRole !== "viewer"));
  const qs = hostel ? `?h=${hostel.hostel_id}${block ? `&b=${block}` : ""}` : "";
  return { ctx, ldb, hostels, hostel, blocks, block, canAct, isHead: hostel?.my_level === "head" && !ctx.readOnly, qs };
}

export const PASS_STATUS: Record<string, string> = {
  pending: "Asked", approved: "Approved", out: "Out", back: "Back", declined: "Declined", cancelled: "Cancelled",
};
export const COMPLAINT_CATEGORIES: [string, string][] = [
  ["room", "Room"], ["electrical", "Electrical"], ["plumbing", "Plumbing"], ["cleaning", "Cleaning"], ["furniture", "Furniture"],
  ["internet", "Internet"], ["water", "Water"], ["security", "Security"], ["mess", "Mess"], ["roommate", "Roommate"],
  ["noise", "Noise"], ["conduct", "Conduct"], ["other", "Other"],
];
export const COMPLAINT_KIND: Record<string, string> = { complaint: "Complaint", room_change: "Room change", discipline: "Discipline note" };
export const COMPLAINT_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved", closed: "Closed" };
export const CHECKIN_KIND: Record<string, string> = { in: "In", out: "Out", visitor_in: "Visitor in", visitor_out: "Visitor out" };

/** A timestamp as shown in hostel lists: 3 Dec, 6:30 pm (India time). */
export function fmtWhen(ts: string | null | undefined): string {
  if (!ts) return "";
  return new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}
/** "datetime-local" value (India time) to an ISO timestamp with the +05:30 offset. */
export function localToIso(v: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+05:30` : null;
}
