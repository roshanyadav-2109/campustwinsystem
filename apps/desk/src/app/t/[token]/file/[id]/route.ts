import { NextResponse, type NextRequest } from "next/server";
import { publicDb, isToken } from "@/lib/public";
import { presignGetNamed } from "@/lib/r2";
import { clientIp, lockedFor, failed } from "@/lib/throttle";

// A requester's download of a file they can see on their request. The database decides (never internal notes) and logs it;
// the answer is a redirect to a two-minute storage link that always downloads.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params;
  if (!isToken(token) || !/^\d{1,12}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const key = `desk-dl:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return new NextResponse("Too many downloads. Try again in a few minutes.", { status: 429 });
  await failed(key, 60);
  const { data } = await publicDb().rpc("track_attachment", { p_token: token, p_att: Number(id) });
  const f = data as { key: string; name: string } | null;
  if (!f) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(await presignGetNamed(f.key, f.name, 120, { user: null }), { status: 302, headers: { "Cache-Control": "no-store" } });
}
