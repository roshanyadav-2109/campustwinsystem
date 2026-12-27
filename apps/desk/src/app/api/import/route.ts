import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";

// Ticket import steps, called by the Import page with the signed-in person's own session (the database functions check that
// they are an owner or desk admin again): stage rows in chunks, look at the summary, then commit in chunks.
//   POST {action:"stage", source, file_name, batch?, rows:[{...}]}  -> {batch}
//   POST {action:"summary", batch}                                   -> {counts, problems:[...]}
//   POST {action:"commit", batch}                                    -> {done, remaining}
//   POST {action:"keep", batch, file_name, headers, matching, rows} -> {file}   every column and row of the file is kept (1158)
//   POST {action:"attach", batch}                                    -> {details}  the other columns go onto their requests
//   POST {action:"cancel", batch}                                    -> {ok:true}
const MAX_BODY = 300_000;
const head = { "Cache-Control": "no-store" };
const fail = (status: number, message: string) => NextResponse.json({ error: message }, { status, headers: head });

export async function POST(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isDeskAdmin && !ctx.isAdmin) return fail(403, "Only an owner or desk admin can import tickets.");
  if (ctx.readOnly) return fail(402, "This desk is read-only until the plan is paid.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "Send smaller parts of the file.");
  const text = await req.text();
  if (text.length > MAX_BODY) return fail(413, "Send smaller parts of the file.");
  let b: { action?: string; source?: string; file_name?: string; batch?: number; rows?: unknown; headers?: unknown; matching?: unknown };
  try { b = JSON.parse(text); } catch { return fail(400, "The request is not valid JSON."); }
  const l = loose(ctx.db);
  const batch = Number.isInteger(b.batch) ? (b.batch as number) : null;

  if (b.action === "stage") {
    if (!Array.isArray(b.rows) || b.rows.length === 0 || b.rows.length > 200) return fail(400, "Send between 1 and 200 rows at a time.");
    const { data, error } = await l.rpc("import_stage", { p_org: ctx.org.id, p_source: String(b.source ?? "import"), p_file: String(b.file_name ?? "").slice(0, 200), p_rows: b.rows, p_batch: batch });
    return error ? fail(422, friendly(error.message)) : NextResponse.json({ batch: data }, { headers: head });
  }
  if (!batch) return fail(400, "Missing batch.");
  if (b.action === "keep") {
    if (!Array.isArray(b.rows) || b.rows.length > 200) return fail(400, "Send at most 200 rows at a time.");
    const { data, error } = await l.rpc("import_keep_rows", { p_batch: batch, p_file: String(b.file_name ?? "").slice(0, 200), p_headers: b.headers, p_matching: b.matching, p_rows: b.rows });
    return error ? fail(422, friendly(error.message)) : NextResponse.json({ file: data }, { headers: head });
  }
  if (b.action === "attach") {
    const { data, error } = await l.rpc("import_attach", { p_batch: batch });
    return error ? fail(422, friendly(error.message)) : NextResponse.json(data, { headers: head });
  }
  if (b.action === "summary") {
    const { data, error } = await l.rpc("import_summary", { p_batch: batch });
    return error ? fail(422, friendly(error.message)) : NextResponse.json(data, { headers: head });
  }
  if (b.action === "commit") {
    const { data, error } = await l.rpc("import_commit", { p_batch: batch, p_limit: 100 });
    return error ? fail(422, friendly(error.message)) : NextResponse.json(data, { headers: head });
  }
  if (b.action === "cancel") {
    const { error } = await l.rpc("import_cancel", { p_batch: batch });
    return error ? fail(422, friendly(error.message)) : NextResponse.json({ ok: true }, { headers: head });
  }
  return fail(400, "Unknown step.");
}
