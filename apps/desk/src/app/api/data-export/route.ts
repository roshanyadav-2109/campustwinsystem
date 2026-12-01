import { getCtx } from "@/lib/context";
import { loose } from "@/lib/webhooks";

// Everything the organisation holds, as one JSON file (exit and data-protection requests): owner or desk admin only. Confidential cases are never included.
// The database lists the tables (and logs the export); each table is read in pages and streamed, so nothing is held in memory.
// Credentials and sessions are never included. /api/data-export?table=voucher gives one table as CSV.
export async function GET(req: Request) {
  const { db, org, isAdmin, isOwner, isDeskAdmin } = await getCtx();
  if (!isAdmin && !isOwner && !isDeskAdmin) return new Response("Only an owner or desk admin can export all data.", { status: 403 });
  const l = loose(db);
  const { data: tables, error } = await l.rpc("export_begin", { p_org: org.id });
  if (error) return new Response("Could not start the export.", { status: 400 });
  const list = (tables ?? []) as { name: string; rows: number; paged: boolean }[];
  const one = new URL(req.url).searchParams.get("table");
  const enc = new TextEncoder();
  const stamp = new Date().toISOString().slice(0, 10);

  async function* pages(name: string) {
    let after = 0;
    for (let i = 0; i < 2000; i++) {
      const { data, error: e } = await l.rpc("export_table", { p_org: org.id, p_table: name, p_after: after, p_limit: 2000 });
      if (e || !data) throw new Error(e?.message ?? "export failed");
      yield data.rows as Record<string, unknown>[];
      if (!data.more) return;
      after = data.last_id;
    }
  }

  if (one) {
    if (!list.some((t) => t.name === one)) return new Response("Unknown table.", { status: 404 });
    const { csvLine } = await import("@/lib/csv-e");
    const body = new ReadableStream({
      async start(c) {
        try {
          let head: string[] | null = null;
          for await (const rows of pages(one)) {
            if (!head && rows.length) { head = Object.keys(rows[0]); c.enqueue(enc.encode(csvLine(head) + "\r\n")); }
            for (const r of rows) c.enqueue(enc.encode(csvLine((head ?? []).map((k) => (typeof r[k] === "object" && r[k] !== null ? JSON.stringify(r[k]) : r[k]))) + "\r\n"));
          }
          c.close();
        } catch (e) { c.error(e); }
      },
    });
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${one}-${stamp}.csv"`, "Cache-Control": "no-store" } });
  }

  const body = new ReadableStream({
    async start(c) {
      try {
        c.enqueue(enc.encode(`{"exported_on":"${stamp}","organisation":${JSON.stringify(org.name)},"tables":{`));
        let first = true;
        for (const t of list) {
          c.enqueue(enc.encode(`${first ? "" : ","}${JSON.stringify(t.name)}:[`));
          first = false;
          let firstRow = true;
          for await (const rows of pages(t.name)) {
            for (const r of rows) { c.enqueue(enc.encode(`${firstRow ? "" : ","}${JSON.stringify(r)}`)); firstRow = false; }
          }
          c.enqueue(enc.encode("]"));
        }
        c.enqueue(enc.encode("}}"));
        c.close();
      } catch (e) { c.error(e); }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="eternity-desk-export-${stamp}.json"`, "Cache-Control": "no-store" } });
}
