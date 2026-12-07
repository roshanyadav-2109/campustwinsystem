import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { toCsv } from "@/lib/reports";
import type { TaskReport } from "@/lib/tasks";

// CSV of the task report, on the signed-in person's own session (the database refuses anyone who may not read it). Logged in the access log.
export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const from = u.searchParams.get("from") ?? "", to = u.searchParams.get("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to)) return new Response("Choose dates.", { status: 400 });
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const x = await l.rpc("task_report", { p_org: ctx.org.id, p_from: from, p_to: to });
  if (x.error || !x.data) return new Response("You cannot download this report.", { status: 403 });
  const r = x.data as TaskReport;
  const rows = r.by_person.map((p) => [p.name, p.due, p.done, p.on_time, p.late, p.overdue_open, p.on_time_pct]);
  rows.push(["All tasks", r.due, r.done, r.on_time, r.late, r.overdue_open, r.on_time_pct]);
  await l.rpc("access_event", { p_org: ctx.org.id, p_action: "export", p_entity: "tasks", p_entity_id: "report", p_label: `${from} to ${to}`, p_reason: null, p_detail: { rows: rows.length } });
  return new Response(toCsv(["Person", "Tasks due", "Done", "Done on time", "Done late", "Overdue, not done", "On time percent"], rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="desk-tasks-${from}-${to}.csv"`, "Cache-Control": "no-store" },
  });
}
