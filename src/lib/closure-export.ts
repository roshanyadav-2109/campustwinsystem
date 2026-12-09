import "server-only";

// The export of a closed institution (0930): one table at a time, as CSV or JSON lines, built by the database in pieces of
// up to 2,000 rows and passed straight on to the browser as one download. Nothing is stored anywhere on the way.
type Piece = { data?: string; next?: string | null; error?: string } | null;
export type PieceFn = (after: string) => Promise<Piece>;

export function exportResponse(tbl: string, format: "csv" | "json", label: string, piece: PieceFn): Response {
  const enc = new TextEncoder();
  let after = "";
  let finished = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      if (finished) { ctrl.close(); return; }
      const p = await piece(after);
      if (!p || p.error) { ctrl.error(new Error(p?.error ?? "export failed")); return; }
      if (p.data) ctrl.enqueue(enc.encode(p.data));
      if (p.next) after = p.next; else { finished = true; ctrl.close(); }
    },
  });
  const safe = `${label}-${tbl}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
  return new Response(stream, {
    headers: {
      "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/x-ndjson; charset=utf-8",
      "content-disposition": `attachment; filename="${safe}.${format === "csv" ? "csv" : "jsonl"}"`,
      "cache-control": "no-store",
    },
  });
}

export const AREA_LABEL: Record<string, string> = {
  students: "Students", staff: "Staff", fees: "Fees and receipts", results: "Results", attendance: "Attendance",
  finance: "Finance books", hr: "HR and payroll", other: "Everything else",
};
export const AREA_ORDER = ["students", "staff", "fees", "results", "attendance", "finance", "hr", "other"];
