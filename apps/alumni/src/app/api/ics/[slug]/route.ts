import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { loose } from "@/lib/loose";
import { eventIcs } from "@/lib/events";

// One event as a calendar file. A public event (it has a public page) is open to everyone; any other event only to a signed-in person the database lets
// read it. The online link is added only for people who may hold it (public page: never, the link is shown after registration).
const noStore = { "Cache-Control": "private, no-store" };
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const headers = (slug: string) => ({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${slug}.ics"`, ...noStore });

export async function GET(_: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return new NextResponse("Not found", { status: 404, headers: noStore });
  const now = new Date().toISOString();
  // public page first
  const svc = serviceClient("alum");
  const { data: pub } = await svc.rpc("event_public", { p_slug: slug });
  const p = pub as { id: number; institution: string; title: string; description: string | null; starts_at: string; ends_at: string | null; venue: string | null; status: string } | null;
  if (p) return new NextResponse(eventIcs({ id: p.id, slug, title: p.title, description: p.description, starts_at: p.starts_at, ends_at: p.ends_at, venue: p.venue, status: p.status }, p.institution, false, now), { headers: headers(slug) });
  // members: the person's own session decides what they can read
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Not found", { status: 404, headers: noStore });
  const { data: e } = await loose(db).from("event").select("id, org_id, slug").eq("slug", slug).maybeSingle();
  if (!e) return new NextResponse("Not found", { status: 404, headers: noStore });
  const [{ data: d }, { data: link }, { data: org }] = await Promise.all([
    loose(db).rpc("event_ics", { p_event: e.id }), loose(db).rpc("event_join_link", { p_event: e.id }), loose(db).rpc("my_org_list"),
  ]);
  if (!d) return new NextResponse("Not found", { status: 404, headers: noStore });
  const name = ((org ?? []) as { id: string; name: string }[]).find((o) => o.id === e.org_id)?.name ?? "Alumni";
  return new NextResponse(eventIcs({ ...d, online_url: link ?? null }, name, !!link, now), { headers: headers(slug) });
}
