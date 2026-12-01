import "server-only";
import { serviceClient } from "@/lib/service";
import { meetConfig, type MeetKind } from "@/lib/meeting-config";
import { cancelGoogleMeet, cancelTeamsMeet, createGoogleMeet, createTeamsMeet, moveGoogleMeet, moveTeamsMeet, refreshMeetToken } from "@/lib/meeting";
import type { FetchFn } from "@/lib/fetch-type";

// Makes, moves and cancels the calendar event behind an online event's link. The database has already said this person may manage
// the event (event_meeting_info); whatever goes wrong is written on the event (meet_error) and shown to the organiser.
type Ldb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Info = { org_id: string; provider: string | null; event_id: string | null; title: string; description: string | null; starts_at: string; minutes: number; status: string };
const net: FetchFn = (url, init) => fetch(url, init);

async function session(ldb: Ldb, id: number, provider: "google" | "teams") {
  const { data, error } = await ldb.rpc("event_meeting_info", { p_event: id });
  if (error || !data) throw new Error("You cannot change this event.");
  const info = data as Info;
  const k: MeetKind = provider === "google" ? "google" : "microsoft";
  const cfg = meetConfig(k);
  if (!cfg) throw new Error("Video links through this calendar are not switched on yet. Paste your own link instead.");
  const { data: secret } = await serviceClient("alum").rpc("_meeting_secret", { p_org: info.org_id, p_provider: k });
  if (!secret) throw new Error("The calendar is not connected. An office admin can connect it (Events, Online meetings).");
  return { info, token: await refreshMeetToken(net, k, secret as string, cfg) };
}

/** Create the meeting and save its link on the event. Returns a warning when it could not be made. */
export async function createEventMeeting(ldb: Ldb, id: number, provider: "google" | "teams"): Promise<string | null> {
  try {
    const { info, token } = await session(ldb, id, provider);
    const m = { title: info.title, description: info.description ?? "Alumni event arranged through Eternity Alumni.", startIso: info.starts_at, minutes: info.minutes, emails: [] as string[], invite: false };
    const r = provider === "google" ? await createGoogleMeet(net, token, m, crypto.randomUUID()) : await createTeamsMeet(net, token, m);
    await ldb.rpc("event_set_meeting", { p_event: id, p_provider: provider, p_url: r.url, p_event_id: r.eventId, p_error: null });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The video link could not be made.";
    await ldb.rpc("event_set_meeting", { p_event: id, p_provider: null, p_url: null, p_event_id: null, p_error: msg });
    return msg;
  }
}

/** Move the calendar event after the time changed. */
export async function moveEventMeeting(ldb: Ldb, id: number): Promise<string | null> {
  try {
    const { data } = await ldb.rpc("event_meeting_info", { p_event: id });
    const info = data as Info | null;
    if (!info || !info.event_id || (info.provider !== "google" && info.provider !== "teams")) return null;
    const { token } = await session(ldb, id, info.provider);
    if (info.provider === "google") await moveGoogleMeet(net, token, info.event_id, info.starts_at, info.minutes, false);
    else await moveTeamsMeet(net, token, info.event_id, info.starts_at, info.minutes);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "The meeting could not be moved.";
  }
}

export async function cancelEventMeeting(ldb: Ldb, id: number): Promise<string | null> {
  try {
    const { data } = await ldb.rpc("event_meeting_info", { p_event: id });
    const info = data as Info | null;
    if (!info || !info.event_id || (info.provider !== "google" && info.provider !== "teams")) return null;
    const { token } = await session(ldb, id, info.provider);
    if (info.provider === "google") await cancelGoogleMeet(net, token, info.event_id, false);
    else await cancelTeamsMeet(net, token, info.event_id, false);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "The meeting could not be cancelled in the calendar.";
  }
}
