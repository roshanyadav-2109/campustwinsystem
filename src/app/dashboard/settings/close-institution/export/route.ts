import { createClient } from "@/lib/supabase/server";
import { exportResponse } from "@/lib/closure-export";

// One table of a closed institution for the account's main admin (0930): the database checks who is asking on every piece.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const closure = Number(url.searchParams.get("closure"));
  const tbl = url.searchParams.get("tbl") ?? "";
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  if (!closure || !/^[a-z_]+\.[a-z0-9_]+$/.test(tbl)) return new Response("Bad request", { status: 400 });
  const supabase = await createClient();
  const first = await supabase.rpc("closure_export_chunk" as never, { p_closure: closure, p_tbl: tbl, p_after: "", p_format: format } as never);
  const f = first.data as { data?: string; next?: string | null; error?: string } | null;
  if (first.error || !f || f.error) return new Response(f?.error ?? "Not available", { status: 403 });
  let used = false;
  return exportResponse(tbl, format, `closure-${closure}`, async (after) => {
    if (!used) { used = true; return f; }
    const { data, error } = await supabase.rpc("closure_export_chunk" as never, { p_closure: closure, p_tbl: tbl, p_after: after, p_format: format } as never);
    return error ? { error: error.message } : (data as { data?: string; next?: string | null; error?: string });
  });
}
