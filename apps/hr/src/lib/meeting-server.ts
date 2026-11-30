import "server-only";
import { serviceClient } from "./service";
import { meetConfig, type MeetKind } from "./meeting-config";
import { cancelGoogleMeet, cancelTeamsMeet, createGoogleMeet, createTeamsMeet, moveGoogleMeet, moveTeamsMeet, refreshMeetToken } from "./meeting";
import type { FetchFn } from "./directory";

// Makes, moves and cancels the calendar event behind an interview's video link. The interview row is already saved by the database
// function; whatever goes wrong here is written on the interview (meet_error) and told to HR, never lost silently.
type Ldb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Info = { org_id: string; provider: string | null; event_id: string | null; when: string; minutes: number; status: string; invite: boolean;
  round: string | null; kind: string; post: string | null; candidate: string; candidate_email: string; panel_emails: string[] };

const net: FetchFn = (url, init) => fetch(url, init);
const kind = (p: string): MeetKind => (p === "google" ? "google" : "microsoft");

async function session(ldb: Ldb, id: number) {
  const { data, error } = await ldb.rpc("interview_invite_info", { p_id: id });
  if (error || !data) throw new Error("The interview could not be found.");
  const info = data as Info;
  if (info.provider !== "google" && info.provider !== "teams") return { info, token: null as string | null };
  const k = kind(info.provider === "google" ? "google" : "teams");
  const cfg = meetConfig(k);
  if (!cfg) throw new Error("Video links through this calendar are not switched on yet. Use your own link.");
  // the token is read with the service key, only after the database has said this person may schedule interviews (interview_invite_info above)
  const { data: secret } = await serviceClient("hr").rpc("_meeting_secret", { p_org: info.org_id, p_provider: k });
  if (!secret) throw new Error("The calendar is not connected. Ask the owner or HR Head to connect it (Settings, Interview calendar).");
  return { info, token: await refreshMeetToken(net, k, secret as string, cfg) };
}
const title = (i: Info) => `Interview: ${i.candidate}${i.post ? ` (${i.post})` : ""}${i.round ? `, ${i.round}` : ""}`;

// Returns a warning text when the link could not be made; null when all is well (or there is nothing to do).
export async function createMeeting(ldb: Ldb, id: number): Promise<string | null> {
  try {
    const { info, token } = await session(ldb, id);
    if (!token) return null;
    const m = { title: title(info), description: "Interview arranged through Eternity HR.", startIso: info.when, minutes: info.minutes,
      emails: [info.candidate_email, ...info.panel_emails], invite: info.invite };
    const r = info.provider === "google" ? await createGoogleMeet(net, token, m, crypto.randomUUID()) : await createTeamsMeet(net, token, m);
    await ldb.rpc("interview_set_meeting", { p_id: id, p_url: r.url, p_event_id: r.eventId, p_error: null });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The video link could not be made.";
    await ldb.rpc("interview_set_meeting", { p_id: id, p_url: null, p_event_id: null, p_error: msg });
    return msg;
  }
}

export async function moveMeeting(ldb: Ldb, id: number): Promise<string | null> {
  try {
    const { info, token } = await session(ldb, id);
    if (!token || !info.event_id) return null;
    if (info.provider === "google") await moveGoogleMeet(net, token, info.event_id, info.when, info.minutes, info.invite);
    else await moveTeamsMeet(net, token, info.event_id, info.when, info.minutes);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The meeting could not be moved.";
    await ldb.rpc("interview_set_meeting", { p_id: id, p_url: null, p_event_id: null, p_error: "Time not updated in the calendar: " + msg });
    return msg;
  }
}

export async function cancelMeeting(ldb: Ldb, id: number): Promise<string | null> {
  try {
    const { info, token } = await session(ldb, id);
    if (!token || !info.event_id) return null;
    if (info.provider === "google") await cancelGoogleMeet(net, token, info.event_id, info.invite);
    else await cancelTeamsMeet(net, token, info.event_id, info.invite);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "The meeting could not be cancelled in the calendar.";
  }
}
