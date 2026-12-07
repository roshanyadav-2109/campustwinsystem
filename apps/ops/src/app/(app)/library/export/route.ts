/* eslint-disable @typescript-eslint/no-explicit-any */
import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";

// CSV downloads for the library (package D): loans (open, overdue, fines, returned) and the door log for a day.
// Row security and the 0318 functions decide which branches' rows come back.
export async function GET(req: Request) {
  const ctx = await getOpsCtx();
  if (!seesArea(ctx, "library")) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const branch = /^\d+$/.test(u.searchParams.get("u") ?? "") ? Number(u.searchParams.get("u")) : null;
  const what = u.searchParams.get("what") ?? "open";
  const ldb = loose(ctx.db);
  let lines: string[];
  if (what === "visits") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get("d") ?? "") ? u.searchParams.get("d") : null;
    if (!branch) return new Response("Choose a branch", { status: 400 });
    const { data } = await ldb.rpc("ops_lib_visits", { p_branch: branch, p_day: day });
    const t = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) : "");
    lines = [csvLine(["Name", "Detail", "In", "Out", "How"]), ...((data ?? []) as any[]).map((r) => csvLine([r.name, r.detail, t(r.in_at), t(r.out_at), r.source]))];
  } else if (["open", "overdue", "fines", "returned"].includes(what)) {
    const { data } = await ldb.rpc("ops_lib_loans", { p_branch: branch, p_view: what, p_member_kind: null, p_member_id: null });
    lines = [csvLine(["Branch", "Title", "Accession", "Copy", "Member", "Member detail", "Lent", "Due", "Returned", "Days late", "Fine", "Fine paid", "Waived", "Renewals"]),
      ...((data ?? []) as any[]).map((r) => csvLine([r.branch, r.title, r.accession_no, r.copy_no ?? "", r.member_name, r.member_detail, r.issued_on, r.due_on, r.returned_on ?? "",
        Number(r.days_late), Number(r.fine_amount), r.fine_paid ? "yes" : "no", r.fine_waived ? "yes" : "no", Number(r.renewals)]))];
  } else if (what === "usage" || what === "eresources-opened") {
    const d = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get(k) ?? "") ? u.searchParams.get(k) : null);
    const { data, error } = await ldb.rpc("library_usage_report", { p_from: d("from"), p_to: d("to") });
    if (error || !data) return new Response("Not allowed, or the period is longer than two years", { status: 400 });
    if (what === "usage") {
      const ms = data.months as { month: string; kind: string; audience: string; n: number }[];
      const SEARCH = ["search", "search_empty"]; const member = (m: { audience: string }) => m.audience !== "public";
      const months = [...new Set(ms.map((m) => m.month))].sort();
      lines = [csvLine(["Month", "Searches by members", "Titles viewed by members", "E-resource openings", "Reservations", "Public searches", "Public titles viewed"]),
        ...months.map((mo) => { const x = (f: (m: { kind: string; audience: string }) => boolean) => ms.filter((m) => m.month === mo && f(m)).reduce((n, m) => n + m.n, 0);
          return csvLine([mo, x((m) => member(m) && SEARCH.includes(m.kind)), x((m) => member(m) && m.kind === "item_view"), x((m) => m.kind === "resource_open"), x((m) => m.kind === "hold"),
            x((m) => !member(m) && SEARCH.includes(m.kind)), x((m) => !member(m) && m.kind === "item_view")]); })];
    } else {
      lines = [csvLine(["E-resource", "Kind", "Provider", "Openings"]), ...(data.resources as any[]).map((r) => csvLine([r.title ?? "(removed)", r.kind ?? "", r.provider ?? "", Number(r.n)]))];
    }
  } else return new Response("Unknown report", { status: 400 });
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="library-${what}.csv"`, "Cache-Control": "no-store" },
  });
}
