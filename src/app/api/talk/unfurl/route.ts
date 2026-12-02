import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// TALK link previews: the title (and channel or description) of a link someone is writing, fetched once and kept in
// talk.talk_embed (0816) so a post never fetches anything when it is viewed. Only for people in a TALK (the cache read
// checks it), only https, only hostnames (no IPs, no ports), at most 64 KB of a page's head, 4 seconds.
export async function GET(request: NextRequest) {
  const u = request.nextUrl.searchParams.get("u") ?? "";
  let url: URL;
  try { url = new URL(u); } catch { return NextResponse.json({}, { status: 400 }); }
  if (url.protocol !== "https:" || url.port || u.length > 500 || /^[\d.]+$|^\[|^localhost$|\.local$|\.internal$/i.test(url.hostname)) return NextResponse.json({}, { status: 400 });

  const supabase = await createClient();
  const { data: cached, error } = await supabase.rpc("talk_embed_get" as never, { p_urls: [u] } as never);
  if (error) return NextResponse.json({}, { status: 401 });
  const hit = (cached as Record<string, Record<string, unknown>> | null)?.[u];
  if (hit) return NextResponse.json(hit, { headers: { "cache-control": "private, max-age=3600" } });

  const host = url.hostname.replace(/^www\./, "");
  let data: Record<string, string> = {};
  let ok = false;
  try {
    if (host === "youtu.be" || host.endsWith("youtube.com")) {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(4000) });
      if (r.ok) {
        const j = (await r.json()) as { title?: string; author_name?: string };
        data = { kind: "video", title: (j.title ?? "").slice(0, 200), sub: (j.author_name ?? "").slice(0, 200), site: "YouTube" };
        ok = true;
      }
    } else {
      const r = await fetch(u, { signal: AbortSignal.timeout(4000), redirect: "follow", headers: { accept: "text/html", "user-agent": "TALK link preview" } });
      if (r.ok && (r.headers.get("content-type") ?? "").includes("text/html") && r.body) {
        // read only the start of the page (the <head>)
        const reader = r.body.getReader();
        let html = "", n = 0;
        while (n < 65536) { const { done, value } = await reader.read(); if (done || !value) break; n += value.length; html += new TextDecoder().decode(value); if (/<\/head>/i.test(html)) break; }
        reader.cancel().catch(() => {});
        const meta = (p: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']{1,300})`, "i"))?.[1]
          ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']{1,300})["'][^>]*(?:property|name)=["']${p}["']`, "i"))?.[1];
        const unesc = (s?: string) => (s ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
        const title = unesc(meta("og:title") ?? html.match(/<title[^>]*>([^<]{1,300})/i)?.[1]);
        data = { kind: "site", title: title.slice(0, 200), sub: unesc(meta("og:description") ?? meta("description")).slice(0, 200), site: unesc(meta("og:site_name")) || host };
        ok = !!title;
      }
    }
  } catch { ok = false; }
  if (!ok) data = { kind: host === "youtu.be" || host.endsWith("youtube.com") ? "video" : "site", site: host };
  // the shared cache is written by the server only (nobody can plant a title for others)
  try { await createAdminClient().rpc("talk_embed_put" as never, { p_url: u, p_ok: ok, p_data: data } as never); } catch { /* the preview still works */ }
  return NextResponse.json({ ...data, ok }, { headers: { "cache-control": "private, max-age=3600" } });
}
