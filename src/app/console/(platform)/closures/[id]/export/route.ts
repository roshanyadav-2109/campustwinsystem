import { createAdminClient } from "@/lib/supabase/admin";
import { gate } from "@/lib/support";
import { exportResponse } from "@/lib/closure-export";

// One table of a closed institution, streamed as CSV or JSON lines (console owners only).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await gate("closures", "closures", "downloaded closure export"))) return new Response("Forbidden", { status: 403 });
  const id = Number((await params).id);
  const url = new URL(req.url);
  const tbl = url.searchParams.get("tbl") ?? "";
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  if (!id || !/^[a-z_]+\.[a-z0-9_]+$/.test(tbl)) return new Response("Bad request", { status: 400 });
  const core = createAdminClient().schema("core" as never);
  const { data: c } = await core.from("closure" as never).select("label").eq("id" as never, id as never).maybeSingle();
  if (!c) return new Response("Not found", { status: 404 });
  return exportResponse(tbl, format, (c as { label: string }).label, async (after) => {
    const { data, error } = await core.rpc("closure_export_chunk" as never, { p_closure: id, p_tbl: tbl, p_after: after, p_format: format, p_limit: 2000 } as never);
    return error ? { error: error.message } : (data as { data?: string; next?: string | null; error?: string });
  });
}
