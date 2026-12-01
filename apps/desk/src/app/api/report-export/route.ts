import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { resolvePeriod, fyStart, toCsv } from "@/lib/reports";
import { todayIST } from "@/lib/format";

// CSV downloads for the reports, with the signed-in person's own session (the database refuses anyone who may not see reports).
// Every download is written to the access log. Lists never include cases the person cannot open.
export const dynamic = "force-dynamic";

type Row = Record<string, string | number | null>;
const R = (rows: Row[], keys: string[]) => rows.map((r) => keys.map((k) => r[k] as string | number | null));

export async function GET(req: Request) {
  const u = new URL(req.url);
  const r = u.searchParams.get("r") ?? "";
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const org = ctx.org.id;
  const per = resolvePeriod({ period: "custom", from: u.searchParams.get("from") ?? undefined, to: u.searchParams.get("to") ?? undefined });
  const a = { p_org: org, p_from: per.from, p_to: per.to };
  let head: string[] = [], rows: (string | number | null)[][] = [];
  const call = async (fn: string, args: Record<string, unknown>) => {
    const x = await l.rpc(fn, args);
    if (x.error) throw new Error(x.error.message);
    return (x.data ?? []) as Row[];
  };
  try {
    if (r === "volume") {
      const by = u.searchParams.get("by") ?? "type";
      head = [by, "Received", "Resolved"]; rows = R(await call("report_volume", { ...a, p_by: by }), ["bucket", "received", "resolved"]);
    } else if (r === "ageing") {
      head = ["Age", "Open", "Past deadline"]; rows = R(await call("report_ageing", { p_org: org }), ["bucket", "tickets", "overdue"]);
    } else if (r === "times") {
      head = ["Type", "Replied", "Reply typical (working minutes)", "Reply 9 in 10", "Resolved", "Resolve typical (working minutes)", "Resolve 9 in 10"];
      rows = R(await call("report_times", { ...a, p_by: "type" }), ["bucket", "responded", "respond_median", "respond_p90", "resolved", "resolve_median", "resolve_p90"]);
    } else if (r === "sla") {
      head = ["Clock", "Met", "Missed", "Still running", "Met percent"]; rows = R(await call("report_sla", a), ["clock", "met", "breached", "running", "attainment"]);
    } else if (r === "breaches") {
      head = ["Request", "Subject", "Deadline", "Due", "Late (minutes)", "Status", "Team"];
      rows = R(await call("report_breaches", { ...a, p_limit: 500 }), ["ref", "subject", "clock", "due", "late_minutes", "status", "team"]);
    } else if (r === "workload") {
      head = ["Person", "Open", "Past deadline", "Resolved in 30 days", "Resolve typical (working minutes)"];
      rows = R(await call("report_workload", { p_org: org }), ["email", "open_tickets", "overdue", "resolved_30d", "resolve_median"]);
    } else if (r === "csat") {
      head = ["Week of", "Ratings", "Average", "2 or lower"]; rows = R(await call("report_csat", a), ["week", "ratings", "average", "low"]);
    } else if (r === "annual") {
      const fy = u.searchParams.get("fy") ?? "";
      const start = /^\d{4}-\d{2}-\d{2}$/.test(fy) ? fy : fyStart(todayIST());
      head = ["Month", "Group", "Received", "Resolved", "Pending at month end", "Average days to resolve"];
      rows = R(await call("report_annual", { p_org: org, p_fy_start: start }), ["month", "grp", "received", "resolved", "pending_end", "avg_days"]);
    } else if (r === "statutory") {
      const x = await l.rpc("report_statutory", a);
      if (x.error) throw new Error(x.error.message);
      const s = x.data as Record<string, unknown> & { stages?: { stage: string; open: number; overdue: number }[] };
      head = ["Figure", "Value"];
      rows = [["Received", s.received as number], ["Open", s.open as number], ["Past deadline", s.overdue as number], ["Closed", s.closed as number], ["Average days to close", s.avg_days as number],
        ["Appeals", s.appeals as number], ["Confidential cases", s.confidential as number], ...(s.stages ?? []).map((g) => [`Open at stage: ${g.stage}`, g.open] as (string | number)[])];
    } else return new Response("Unknown report", { status: 400 });
  } catch {
    return new Response("You cannot download this report.", { status: 403 });
  }
  await l.rpc("access_event", { p_org: org, p_action: "export", p_entity: "report", p_entity_id: r, p_label: `${r} ${per.from} to ${per.to}`, p_reason: null, p_detail: { rows: rows.length } });
  return new Response(toCsv(head, rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="desk-${r}-${per.from}-${per.to}.csv"`, "Cache-Control": "no-store" },
  });
}
