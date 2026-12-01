import "server-only";
import { serviceClient } from "@/lib/service";
import { meetConfig, type MeetKind } from "@/lib/meeting-config";
import { cancelGoogleMeet, cancelTeamsMeet, createGoogleMeet, createTeamsMeet, moveGoogleMeet, moveTeamsMeet, refreshMeetToken, type FetchFn } from "@/lib/meeting";

// Makes, moves and cancels the calendar event behind a round's (or one interview slot's) video link. The database has already said
// this person may manage the drive (plc.meeting_info returns null otherwise); whatever goes wrong is written on the row (meet_error)
// and shown to the office. Pattern copied from Eternity HR 0311 / Alumni; OFF until the OAuth apps are set (lib/meeting-config.ts).
type Ldb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Info = { org_id: string; provider: string | null; event_id: string | null; title: string; starts_at: string | null; minutes: number; status: string };
const net: FetchFn = (url, init) => fetch(url, init) as unknown as ReturnType<FetchFn>;

async function info(ldb: Ldb, round: number, slot: number | null): Promise<Info> {
  const { data, error } = await ldb.rpc("meeting_info", { p_round: round, p_slot: slot });
  if (error || !data) throw new Error("You cannot change this round.");
  return data as Info;
}
async function token(orgId: string, provider: "google" | "teams"): Promise<string> {
  const k: MeetKind = provider === "google" ? "google" : "microsoft";
  const cfg = meetConfig(k);
  if (!cfg) throw new Error("Video links through this calendar are not switched on yet. Paste your own link instead.");
  const { data: secret } = await serviceClient("plc").rpc("_meeting_secret", { p_org: orgId, p_provider: k });
  if (!secret) throw new Error("The calendar is not connected. The TPO head can connect it (Drives, Interview calendar).");
  return refreshMeetToken(net, k, secret as string, cfg);
}

/** Create the meeting for a round (slot null) or one slot and save its link. Returns a warning, or null when it worked. */
export async function createMeeting(ldb: Ldb, round: number, slot: number | null, provider: "google" | "teams"): Promise<string | null> {
  try {
    const i = await info(ldb, round, slot);
    if (!i.starts_at) throw new Error("Set the time first.");
    const t = await token(i.org_id, provider);
    const m = { title: i.title, description: "Arranged through Eternity Placement.", startIso: i.starts_at, minutes: i.minutes, emails: [] as string[], invite: false };
    const r = provider === "google" ? await createGoogleMeet(net, t, m, crypto.randomUUID()) : await createTeamsMeet(net, t, m);
    await ldb.rpc("meeting_set", { p_round: round, p_slot: slot, p_provider: provider, p_url: r.url, p_event_id: r.eventId, p_error: null });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The video link could not be made.";
    await ldb.rpc("meeting_set", { p_round: round, p_slot: slot, p_provider: null, p_url: null, p_event_id: null, p_error: msg });
    return msg;
  }
}

/** Move the calendar event after the time changed (nothing to do for own links). */
export async function moveMeeting(ldb: Ldb, round: number, slot: number | null): Promise<string | null> {
  try {
    const i = await info(ldb, round, slot);
    if (!i.event_id || !i.starts_at || (i.provider !== "google" && i.provider !== "teams")) return null;
    const t = await token(i.org_id, i.provider);
    if (i.provider === "google") await moveGoogleMeet(net, t, i.event_id, i.starts_at, i.minutes, false);
    else await moveTeamsMeet(net, t, i.event_id, i.starts_at, i.minutes);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "The meeting could not be moved.";
  }
}

export async function cancelMeeting(ldb: Ldb, round: number, slot: number | null): Promise<string | null> {
  try {
    const i = await info(ldb, round, slot);
    if (!i.event_id || (i.provider !== "google" && i.provider !== "teams")) return null;
    const t = await token(i.org_id, i.provider);
    if (i.provider === "google") await cancelGoogleMeet(net, t, i.event_id, false);
    else await cancelTeamsMeet(net, t, i.event_id, false);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "The meeting could not be cancelled in the calendar.";
  }
}
