// Interview and round links (copied from Eternity Alumni lib/meeting.ts): create, move and cancel a Google Meet or Microsoft Teams meeting through the organisation's connected calendar.
// Pure (the fetch function is passed in) so tests can mock the network and no real key is ever needed.
//
// Google Calendar API, events.insert with conferenceData.createRequest (conferenceSolutionKey.type "hangoutsMeet") and conferenceDataVersion=1;
//   the link comes back as hangoutLink / conferenceData.entryPoints[video].uri; sendUpdates controls the invitation mail. Scope calendar.events.
//   https://developers.google.com/workspace/calendar/api/guides/create-events#conferencing
//   https://developers.google.com/workspace/calendar/api/v3/reference/events/insert
//   https://developers.google.com/identity/protocols/oauth2/scopes
// Microsoft Graph, create event: POST /me/events with isOnlineMeeting true and onlineMeetingProvider "teamsForBusiness"; the link is
//   onlineMeeting.joinUrl. Update is PATCH /me/events/{id}; cancel with attendees is POST /me/events/{id}/cancel, without is DELETE. Delegated Calendars.ReadWrite.
//   https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0
//   https://learn.microsoft.com/en-us/graph/api/event-cancel?view=graph-rest-1.0
//   https://learn.microsoft.com/en-us/graph/outlook-calendar-online-meetings

// The shape of fetch these helpers use, so tests can pass a fake one.
export type FetchFn = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type MeetProvider = "google" | "teams";
export const GOOGLE_MEET_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const MS_MEET_SCOPE = "offline_access Calendars.ReadWrite";

export type MeetInput = { title: string; description?: string; startIso: string; minutes: number; emails: string[]; invite: boolean };
export type MeetResult = { url: string; eventId: string };

const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const GRAPH = "https://graph.microsoft.com/v1.0/me/events";

const endIso = (startIso: string, minutes: number) => new Date(new Date(startIso).getTime() + minutes * 60000).toISOString();
const cleanEmails = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))].slice(0, 30);
const bad = (status: number) => new Error(status === 401 || status === 403
  ? "The calendar refused access. Ask the TPO head to connect it again (Drives, Interview calendar)."
  : `The calendar answered with an error (${status}).`);

async function call(f: FetchFn, url: string, token: string, method: string, body?: unknown) {
  const r = await f(url, { method, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r;
}

// ------------------------------------------------------------ Google Meet
export async function createGoogleMeet(f: FetchFn, token: string, m: MeetInput, requestId: string): Promise<MeetResult> {
  const emails = m.invite ? cleanEmails(m.emails) : [];
  const body = {
    summary: m.title, description: m.description,
    start: { dateTime: m.startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso(m.startIso, m.minutes), timeZone: "Asia/Kolkata" },
    ...(emails.length ? { attendees: emails.map((email) => ({ email })) } : {}),
    conferenceData: { createRequest: { requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
  };
  const r = await call(f, `${GCAL}?conferenceDataVersion=1&sendUpdates=${emails.length ? "all" : "none"}`, token, "POST", body);
  if (!r.ok) throw bad(r.status);
  let j = (await r.json()) as GEvent;
  let url = googleLink(j);
  if (!url && j.id) {   // the room can still be pending; look once more
    const g = await call(f, `${GCAL}/${encodeURIComponent(j.id)}?conferenceDataVersion=1`, token, "GET");
    if (g.ok) { j = (await g.json()) as GEvent; url = googleLink(j); }
  }
  if (!j.id || !url) throw new Error("Google did not give a Meet link. Use your own link instead.");
  return { url, eventId: j.id };
}
type GEvent = { id?: string; hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] } };
function googleLink(j: GEvent): string | null {
  const u = j.hangoutLink ?? j.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri;
  return typeof u === "string" && u.startsWith("https://") ? u : null;
}

export async function moveGoogleMeet(f: FetchFn, token: string, eventId: string, startIso: string, minutes: number, notify: boolean): Promise<void> {
  const r = await call(f, `${GCAL}/${encodeURIComponent(eventId)}?sendUpdates=${notify ? "all" : "none"}`, token, "PATCH", {
    start: { dateTime: startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso(startIso, minutes), timeZone: "Asia/Kolkata" } });
  if (!r.ok) throw bad(r.status);
}
export async function cancelGoogleMeet(f: FetchFn, token: string, eventId: string, notify: boolean): Promise<void> {
  const r = await call(f, `${GCAL}/${encodeURIComponent(eventId)}?sendUpdates=${notify ? "all" : "none"}`, token, "DELETE");
  if (!r.ok && r.status !== 404 && r.status !== 410) throw bad(r.status);
}

// ------------------------------------------------------------ Microsoft Teams
const graphTime = (iso: string) => new Date(iso).toISOString().replace(/\.\d+Z$/, "");   // UTC, no offset, as Graph wants with timeZone "UTC"

export async function createTeamsMeet(f: FetchFn, token: string, m: MeetInput): Promise<MeetResult> {
  const emails = m.invite ? cleanEmails(m.emails) : [];
  const body = {
    subject: m.title, body: { contentType: "text", content: m.description ?? "" },
    start: { dateTime: graphTime(m.startIso), timeZone: "UTC" }, end: { dateTime: graphTime(endIso(m.startIso, m.minutes)), timeZone: "UTC" },
    attendees: emails.map((address) => ({ emailAddress: { address }, type: "required" })),
    isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness",
  };
  const r = await call(f, GRAPH, token, "POST", body);
  if (!r.ok) throw bad(r.status);
  const j = (await r.json()) as { id?: string; onlineMeeting?: { joinUrl?: string } };
  const url = j.onlineMeeting?.joinUrl;
  if (!j.id || typeof url !== "string" || !url.startsWith("https://")) throw new Error("Microsoft did not give a Teams link. Use your own link instead.");
  return { url, eventId: j.id };
}
export async function moveTeamsMeet(f: FetchFn, token: string, eventId: string, startIso: string, minutes: number): Promise<void> {
  const r = await call(f, `${GRAPH}/${encodeURIComponent(eventId)}`, token, "PATCH", {
    start: { dateTime: graphTime(startIso), timeZone: "UTC" }, end: { dateTime: graphTime(endIso(startIso, minutes)), timeZone: "UTC" } });
  if (!r.ok) throw bad(r.status);
}
export async function cancelTeamsMeet(f: FetchFn, token: string, eventId: string, invited: boolean): Promise<void> {
  const r = invited
    ? await call(f, `${GRAPH}/${encodeURIComponent(eventId)}/cancel`, token, "POST", { comment: "This event has been cancelled." })
    : await call(f, `${GRAPH}/${encodeURIComponent(eventId)}`, token, "DELETE");
  if (!r.ok && r.status !== 404 && r.status !== 410) throw bad(r.status);
}

// ------------------------------------------------------------ sign-in and tokens
export function meetAuthorizeUrl(provider: "google" | "microsoft", clientId: string, redirect: string, state: string): string {
  if (provider === "google") {
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", scope: GOOGLE_MEET_SCOPE, access_type: "offline", prompt: "consent", state });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", response_mode: "query", scope: MS_MEET_SCOPE, prompt: "consent", state });
  return `https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?${q}`;
}

export async function refreshMeetToken(f: FetchFn, provider: "google" | "microsoft", refreshToken: string, cfg: { id: string; secret: string }): Promise<string> {
  const url = provider === "google" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/organizations/oauth2/v2.0/token";
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: cfg.id, client_secret: cfg.secret });
  if (provider === "microsoft") body.set("scope", MS_MEET_SCOPE);
  const r = await f(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
  const j = (await r.json()) as { access_token?: string };
  if (!r.ok || !j.access_token) throw new Error("The saved calendar connection no longer works. Ask the TPO head to connect it again.");
  return j.access_token;
}
