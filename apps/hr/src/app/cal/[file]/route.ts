import { NextResponse, type NextRequest } from "next/server";
import { buildIcs, type FeedEvent } from "@/lib/ics";

// Public, token-in-the-path calendar link (/cal/<48 hex>.ics). One database call (hr.feed_data, service role only), small
// output, short cache. Unknown, revoked or no-longer-allowed links all answer the same 404, so nothing can be probed.
// No cookies, no session: calendar apps fetch this without signing in.
const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const m = /^([0-9a-f]{48})\.ics$/.exec(file);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!m || !url || !key) return notFound();
  type Feed = { name: string; events: FeedEvent[] } | null;
  let data: Feed;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/feed_data`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "hr" },
      body: JSON.stringify({ p_token: m[1] }),
    });
    if (!r.ok) return new NextResponse("Try again later", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });
    data = (await r.json()) as Feed;
  } catch {
    return new NextResponse("Try again later", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });
  }
  if (!data || !Array.isArray(data.events)) return notFound();
  return new NextResponse(buildIcs(data.name, data.events, new Date().toISOString()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="eternity-hr.ics"',
      "Cache-Control": "private, max-age=900",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    },
  });
}
