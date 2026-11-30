import { NextResponse, type NextRequest } from "next/server";
import { chatDb } from "@/lib/chat";

// Polling endpoint for chat: one database call per request, returning only what changed.
//   ?op=unread                              the sidebar badge
//   ?op=inbox                               the conversation list
//   ?op=poll&c=<id>&after=<rev>&cards=1,2   new and changed messages in the open conversation
export const dynamic = "force-dynamic";
const num = (v: string | null) => (v && /^\d{1,15}$/.test(v) ? Number(v) : null);
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const { ldb, org } = await chatDb();
  const op = q.get("op");
  let r;
  if (op === "unread") r = await ldb.rpc("chat_unread", { p_org: org });
  else if (op === "inbox") r = await ldb.rpc("chat_inbox", { p_org: org });
  else if (op === "poll") {
    const c = num(q.get("c"));
    if (!c) return NextResponse.json({ error: "Bad request" }, { status: 400 });
    const cards = (q.get("cards") ?? "").split(",").map(num).filter((n): n is number => n !== null).slice(0, 20);
    r = await ldb.rpc("chat_poll", { p_org: org, p_conv: c, p_after: num(q.get("after")) ?? 0, p_cards: cards, p_read: q.get("read") !== "0" });
  } else return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (r.error) return NextResponse.json({ error: r.error.message }, { status: 400, headers: NO_STORE });
  return NextResponse.json(r.data, { headers: NO_STORE });
}
