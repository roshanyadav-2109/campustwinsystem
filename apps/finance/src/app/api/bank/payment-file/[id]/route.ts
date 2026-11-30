import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The bank file is built in the database after approval (nothing is computed here); the function checks the role,
// uses the checker's approval and logs the download.
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response("Choose a batch.", { status: 400 });
  // a plain link: a prefetch from another site must not use it
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return new Response("Open this from the payment batch page.", { status: 400 });
  const ctx = await getCtx();
  if (ctx.readOnly) return new Response("Your plan has ended; the books are read only.", { status: 403 });
  const { data, error } = await loose(ctx.db).rpc("pay_batch_file", { p_batch: Number(id) });
  if (error) return new Response(error.message, { status: 400 });
  return new Response(String(data.content), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${String(data.filename).replace(/[^A-Za-z0-9._-]/g, "_")}"`, "Cache-Control": "no-store" },
  });
}
