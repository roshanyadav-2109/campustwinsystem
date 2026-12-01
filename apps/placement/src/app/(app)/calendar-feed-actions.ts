"use server";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Calendar subscription links (gap 10): a signed, revocable link per person that Google Calendar or Outlook can subscribe to
// without a session. The database keeps only the token's hash (plc.calendar_feed); the link is shown once. A new link replaces
// the old one; "Stop the link" ends it. /api/ics?t=<token> re-checks the person's access on every fetch.
export type FeedResult = { error?: string; ok?: string; link?: string } | null;

export async function calendarFeed(_: FeedResult, f: FormData): Promise<FeedResult> {
  const { db, org, isOffice, isStudent } = await getCtx();
  const office = f.get("office") === "1";
  if (office ? !isOffice : !isStudent) return { error: "Not allowed." };
  const l = loose(db);
  if (f.get("action") === "stop") {
    const { error } = await l.rpc("calendar_feed_revoke", { p_org: org.id, p_office: office });
    return error ? { error: "That could not be done. Try again." } : { ok: "The subscription link no longer works." };
  }
  const { data, error } = await l.rpc("calendar_feed_issue", { p_org: org.id, p_office: office });
  if (error || typeof data !== "string") return { error: "The link could not be made." };
  const host = (await headers()).get("host") ?? "";
  return { ok: "Copy it now: it is shown only once. Any earlier link stopped working.", link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/api/ics?t=${data}` };
}
