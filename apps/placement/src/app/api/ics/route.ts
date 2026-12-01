import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { buildIcs, type FeedEvent } from "@/lib/ics";
import { serviceClient } from "@/lib/service";

// Calendar files (package C) and subscription links (gap 10).
//   ?org=<id>            signed in: the student's rounds and interview slots (plc.my_calendar), with their own links.
//   ?org=<id>&office=1   signed in: the office calendar for the next 92 days (plc.calendar), rounds and drive days, no links.
//   ?t=pcal_<48 hex>     no session (Google Calendar / Outlook subscribe): the person's signed, revocable link. The database
//                        (plc.calendar_feed_read, service role) checks the link and the person's access on every fetch.
const noStore = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f-]{36}$/i;
const ist = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 19);
const day = (d: string, add = 0) => new Date(Date.parse(d + "T00:00:00Z") + add * 86400000).toISOString().slice(0, 10);

function officeEvents(data: { rounds?: unknown; drives?: unknown }): FeedEvent[] {
  const events: FeedEvent[] = [];
  for (const r of (data.rounds ?? []) as { id: number; name: string; company: string; starts_at: string; ends_at: string | null; venue: string | null }[]) {
    events.push({ uid: `plc-round-${r.id}@placement`, allday: false, start: ist(r.starts_at), end: ist(r.ends_at ?? new Date(Date.parse(r.starts_at) + 3600000).toISOString()),
      summary: `${r.company}: ${r.name}`, desc: r.venue ? `Venue: ${r.venue}` : null });
  }
  for (const d of (data.drives ?? []) as { id: number; title: string; starts_on: string | null; ends_on: string | null; venue: string | null }[]) {
    if (!d.starts_on) continue;
    events.push({ uid: `plc-drive-${d.id}@placement`, allday: true, start: d.starts_on, end: day(d.ends_on ?? d.starts_on, 1), summary: `Drive: ${d.title}`, desc: d.venue });
  }
  return events;
}
function studentEvents(data: unknown): FeedEvent[] {
  return ((data ?? []) as { uid: string; title: string; starts_at: string; ends_at: string | null; venue: string | null; link: string | null; stamp: string | null }[]).map((e) => ({
    uid: `${e.uid}@placement`, stamp: e.stamp, allday: false, start: ist(e.starts_at),
    end: ist(e.ends_at ?? new Date(Date.parse(e.starts_at) + 3600000).toISOString()), summary: e.title,
    desc: [e.venue ? `Venue: ${e.venue}` : null, e.link ? `Join: ${e.link}` : null].filter(Boolean).join("\n") || null }));
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t");
  if (token !== null) {
    if (!/^pcal_[0-9a-f]{48}$/.test(token)) return new NextResponse("Not found", { status: 404, headers: noStore });
    const { data, error } = await serviceClient("plc").rpc("calendar_feed_read", { p_token: token });
    const f = data as { kind: "student" | "office"; events?: unknown; cal?: { rounds?: unknown; drives?: unknown } } | null;
    if (error || !f) return new NextResponse("Not found", { status: 404, headers: noStore });
    const isOffice = f.kind === "office";
    return new NextResponse(buildIcs(isOffice ? "Placement drives" : "My placement interviews", isOffice ? officeEvents(f.cal ?? {}) : studentEvents(f.events), new Date().toISOString()), {
      headers: { "Content-Type": "text/calendar; charset=utf-8", ...noStore },
    });
  }
  const org = request.nextUrl.searchParams.get("org") ?? "";
  const office = request.nextUrl.searchParams.get("office") === "1";
  if (!UUID.test(org)) return new NextResponse("Not found", { status: 404, headers: noStore });
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Sign in first", { status: 401, headers: noStore });
  const L = loose(db);
  const now = new Date().toISOString();
  const events: FeedEvent[] = [];
  if (office) {
    const from = now.slice(0, 10);
    const { data, error } = await L.rpc("calendar", { p_org: org, p_from: from, p_to: day(from, 92), p_slots: false });
    if (error || !data) return new NextResponse("Not found", { status: 404, headers: noStore });
    for (const r of (data.rounds ?? []) as { id: number; name: string; company: string; starts_at: string; ends_at: string | null; venue: string | null }[]) {
      events.push({ uid: `plc-round-${r.id}@placement`, allday: false, start: ist(r.starts_at), end: ist(r.ends_at ?? new Date(Date.parse(r.starts_at) + 3600000).toISOString()),
        summary: `${r.company}: ${r.name}`, desc: r.venue ? `Venue: ${r.venue}` : null });
    }
    for (const d of (data.drives ?? []) as { id: number; title: string; starts_on: string | null; ends_on: string | null; venue: string | null }[]) {
      if (!d.starts_on) continue;
      events.push({ uid: `plc-drive-${d.id}@placement`, allday: true, start: d.starts_on, end: day(d.ends_on ?? d.starts_on, 1), summary: `Drive: ${d.title}`, desc: d.venue });
    }
  } else {
    const { data, error } = await L.rpc("my_calendar", { p_org: org });
    if (error || !data) return new NextResponse("Not found", { status: 404, headers: noStore });
    for (const e of data as { uid: string; title: string; starts_at: string; ends_at: string | null; venue: string | null; link: string | null; stamp: string | null }[]) {
      events.push({ uid: `${e.uid}@placement`, stamp: e.stamp, allday: false, start: ist(e.starts_at),
        end: ist(e.ends_at ?? new Date(Date.parse(e.starts_at) + 3600000).toISOString()), summary: e.title,
        desc: [e.venue ? `Venue: ${e.venue}` : null, e.link ? `Join: ${e.link}` : null].filter(Boolean).join("\n") || null });
    }
  }
  return new NextResponse(buildIcs(office ? "Placement drives" : "My placement interviews", events, now), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${office ? "placement-drives" : "my-interviews"}.ics"`, ...noStore },
  });
}
