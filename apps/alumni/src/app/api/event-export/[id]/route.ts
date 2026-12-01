import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";

// Attendance sheet (CSV) for an event: only people who manage the event (the database returns nothing to anyone else). The export is
// written to the access log, because it carries phone numbers and email addresses.
const cell = (v: unknown) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  if (!/^\d+$/.test(raw)) return new NextResponse("Not found", { status: 404 });
  const c = await getCtx();
  const { data } = await loose(c.db).rpc("event_attendance", { p_event: Number(raw) });
  const rows = (data ?? []) as Record<string, unknown>[];
  if (!rows.length) return new NextResponse("Nothing to export", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  await logAccess(c, "export", `event:${raw}`, "Event attendance export");
  const head = ["Name", "Batch", "Programme", "Email", "Phone", "Ticket", "Seats", "Status", "Amount due", "Paid", "Checked in", "Registered", "Guest"];
  const lines = [head.join(",")].concat(rows.map((r) => [r.name, r.batch_year, r.programme, r.email, r.phone, r.ticket, r.seats, r.status, r.amount_due, r.paid ? "yes" : "no", r.checked_in_at ?? "", r.registered_at, r.is_guest ? "yes" : "no"].map(cell).join(",")));
  return new NextResponse("﻿" + lines.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="event-${raw}-attendance.csv"`, "Cache-Control": "private, no-store" } });
}
