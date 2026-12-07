import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { toCsv } from "@/lib/reports";
import { todayIST } from "@/lib/format";
import { BOX_KEYS, ACTION_LABEL, DECISION_LABEL, type FileRow, type EoReport } from "@/lib/eoffice";

// CSV downloads for e-office files, on the signed-in person's own session: the file lists hold only files they may open, the
// dashboard figures only come to team leads, desk admins and viewers. Every download is written to the access log.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const r = u.searchParams.get("r") ?? "";
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const org = ctx.org.id;
  let head: string[] = [], rows: (string | number | null)[][] = [];
  if (r === "files") {
    const box = u.searchParams.get("box") ?? "";
    if (!BOX_KEYS.includes(box)) return new Response("Unknown list", { status: 400 });
    const days = Number(u.searchParams.get("days"));
    const x = await l.rpc("eo_list", { p_org: org, p_box: box, p_days: box === "pending" ? (days >= 1 && days <= 365 ? days : 3) : null, p_q: null });
    if (x.error) return new Response("You cannot download this list.", { status: 403 });
    head = ["File number", "Subject", "Category", "Priority", "Confidential", "Status", "With", "Post", "Asked", "Days held", "Overdue", "Started by", "Started", "Closed", "Decision"];
    rows = ((x.data ?? []) as FileRow[]).map((f) => [f.file_no, f.subject, f.category, f.priority, f.confidential ? "Yes" : "No", f.status, f.with_name, f.with_position, ACTION_LABEL[f.action ?? ""] ?? "",
      f.days_held, f.overdue ? "Yes" : "No", f.created_by_name, f.created_at.slice(0, 10), f.closed_at ? f.closed_at.slice(0, 10) : "", DECISION_LABEL[f.decision ?? ""] ?? ""]);
  } else if (r === "person" || r === "desk") {
    const x = await l.rpc("eo_report", { p_org: org });
    if (x.error || !x.data) return new Response("You cannot download this report.", { status: 403 });
    const d = x.data as EoReport;
    if (r === "person") {
      head = ["Person", "Post", "Files pending", "Overdue", "Oldest (days)"];
      rows = d.by_person.map((p) => [p.name, p.position, p.pending, p.overdue, p.oldest_days]);
    } else {
      head = ["Desk", "Stays", "Average held (hours)"];
      rows = d.by_desk.map((p) => [p.desk, p.stays, p.avg_hours]);
    }
  } else return new Response("Unknown download", { status: 400 });
  await l.rpc("access_event", { p_org: org, p_action: "export", p_entity: "eoffice", p_entity_id: r, p_label: r, p_reason: null, p_detail: { rows: rows.length } });
  return new Response(toCsv(head, rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="desk-files-${r}-${todayIST()}.csv"`, "Cache-Control": "no-store" },
  });
}
