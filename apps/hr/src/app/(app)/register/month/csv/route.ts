import { getCtx } from "@/lib/context";
import { todayIST } from "@/lib/format";
import { monthStart } from "@/lib/time";

// The monthly summary as a CSV file, for people who prefer a spreadsheet.
export async function GET(request: Request) {
  const { db, org, isAdmin, isManager } = await getCtx();
  if (!isAdmin && !isManager) return new Response("Not allowed", { status: 403 });
  const m1 = monthStart(new URL(request.url).searchParams.get("month") ?? undefined, todayIST());
  const [sum, people] = await Promise.all([
    db.rpc("attendance_summary", { p_org: org.id, p_month: m1 }),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).limit(5000),
  ]);
  const who = new Map((people.data ?? []).map((p) => [p.id, p]));
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Employee code", "Name", "Month", "Days in month", "Employed days", "Working days", "Present", "Paid leave", "Holidays", "Week-offs", "Loss of pay", "Of which absent", "Not decided yet", "Late days", "Early exit days", "Payable days"];
  const lines = [head.map(q).join(",")];
  for (const r of sum.data ?? []) {
    const p = who.get(r.employee_id);
    if (!p) continue;
    lines.push([p.code, p.full_name, m1.slice(0, 7), r.days_in_month, r.employed_days, r.working_days, r.present_days, r.paid_leave_days, r.holiday_days, r.week_off_days, r.lwp_days, r.absent_days, r.pending_days, r.late_days, r.early_exit_days, r.payable_days].map(q).join(","));
  }
  return new Response("﻿" + lines.join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="attendance-${m1.slice(0, 7)}.csv"`, "cache-control": "no-store" },
  });
}
