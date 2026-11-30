import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The quarterly TDS statement for resident non-salary payments (Form 140) as the text file Protean's validation utility reads.
// The customer validates it there and files it on the income-tax portal. Not a filing.
export async function GET(req: Request, { params }: { params: Promise<{ ty: string; q: string }> }) {
  const { ty, q } = await params;
  if (!/^20\d\d$/.test(ty) || !/^[1-4]$/.test(q)) return new Response("Bad period", { status: 400 });
  const token = new URL(req.url).searchParams.get("token");
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("tds_form140", { p_org: org.id, p_ty: Number(ty), p_quarter: Number(q), p_prev_token: token && /^\d{15}$/.test(token) ? token : null });
  if (error) return new Response(error.message.slice(0, 200), { status: 403 });
  if (!data.ok) return new Response(JSON.stringify({ errors: data.errors }), { status: 422, headers: { "content-type": "application/json" } });
  return new Response(data.file as string, { headers: { "content-type": "text/plain; charset=us-ascii", "content-disposition": `attachment; filename="${data.filename}"`, "cache-control": "no-store" } });
}
