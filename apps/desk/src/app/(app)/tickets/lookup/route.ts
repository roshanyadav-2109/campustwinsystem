import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { normalizeRef } from "@/lib/refs";

// Type-ahead for merge and link: requests matching a reference or words of the subject, read with the agent's own
// session (row security decides what shows). Called only while someone types in the picker.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.canWork) return NextResponse.json([]);
  const sp = req.nextUrl.searchParams;
  const text = (sp.get("q") ?? "").trim().slice(0, 80);
  const not = Number(sp.get("not")) || 0;
  if (text.length < 2) return NextResponse.json([]);
  let q = loose(ctx.db).from("ticket").select("id, ref, subject, status").eq("org_id", ctx.org.id).is("merged_into", null).neq("id", not);
  const ref = normalizeRef(text);
  if (ref) q = q.eq("ref", ref);
  else {
    const t = text.replace(/[%_,()\\"*:]/g, " ").trim();
    if (!t) return NextResponse.json([]);
    q = q.or(`subject.ilike.%${t}%,ref.ilike.%${t}%,requester_name.ilike.%${t}%`);
  }
  const { data } = await q.order("id", { ascending: false }).limit(8);
  return NextResponse.json(data ?? [], { headers: { "cache-control": "private, no-store" } });
}
