import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { isView, applyView, orderView, type ViewKey } from "@/lib/views";

// "Next request": opens the request after this one in the same queue view (or the first one, when this one has left
// the queue, for example after it was resolved). Read only when clicked, so the request page itself costs nothing more.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  const sp = req.nextUrl.searchParams;
  const raw = sp.get("from");
  const view: ViewKey = isView(raw) ? raw : "mine";
  const after = Number(sp.get("after")) || 0;
  const db = loose(ctx.db);
  const myTeams = view === "myteams"
    ? (((await db.from("team_member").select("team_id").eq("org_id", ctx.org.id).eq("user_id", ctx.userId)).data ?? []) as { team_id: number }[]).map((m) => m.team_id)
    : [];
  const q = applyView(db.from("ticket").select("id").eq("org_id", ctx.org.id).is("merged_into", null), view, myTeams, ctx.userId);
  const { data } = await orderView(q, view).limit(200);
  const ids = ((data ?? []) as { id: number }[]).map((r) => r.id);
  const at = ids.indexOf(after);
  const next = at >= 0 ? ids[at + 1] : ids.find((x) => x !== after);
  const to = next ? `/tickets/${next}?from=${view}` : `/tickets?view=${view}`;
  return NextResponse.redirect(new URL(to, req.url), 303);
}
