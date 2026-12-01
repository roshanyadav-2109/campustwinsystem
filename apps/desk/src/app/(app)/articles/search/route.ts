import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// For the reply box: GET /articles/search?q=words  -> matching articles (every kind an agent may read), best first;
// GET /articles/search?id=12  -> that article with its full text. Uses the agent's own session; row security decides.
export async function GET(req: NextRequest) {
  const { db, org } = await getCtx();
  const l = loose(db);
  const head = { "Cache-Control": "no-store" };
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    if (!/^\d{1,15}$/.test(id)) return NextResponse.json(null, { status: 404, headers: head });
    const { data } = await l.from("article").select("id, title, body, slug, audience, published").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
    return NextResponse.json(data ?? null, { status: data ? 200 : 404, headers: head });
  }
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const { data, error } = await l.rpc("kb_search_agent", { p_org: org.id, p_q: q, p_limit: 8 });
  if (error) return NextResponse.json([], { status: 400, headers: head });
  return NextResponse.json(data ?? [], { headers: head });
}
