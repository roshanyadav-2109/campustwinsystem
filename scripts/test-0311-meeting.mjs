// Node test for the video-link calls and the form helpers, with the network mocked. Run: node scripts/test-0311-meeting.mjs
import assert from "node:assert/strict";
import { createGoogleMeet, moveGoogleMeet, cancelGoogleMeet, createTeamsMeet, moveTeamsMeet, cancelTeamsMeet, meetAuthorizeUrl, refreshMeetToken, GOOGLE_MEET_SCOPE, MS_MEET_SCOPE } from "../apps/hr/src/lib/meeting.ts";
import { cleanSrc, applyLink, shortLink, embedSnippet, sniffAnswerFile, questionsPayload } from "../apps/hr/src/lib/apply-form.ts";

const log = [];
const mk = (responses) => async (url, init = {}) => {
  log.push({ url, method: init.method ?? "GET", auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null });
  const r = responses.shift();
  return { ok: r.status < 400, status: r.status, json: async () => r.body ?? {} };
};
const input = { title: "Interview: Asha", startIso: "2026-12-05T04:30:00.000Z", minutes: 45, emails: ["Asha@X.test", "panel@school.test", "bad", "asha@x.test"], invite: true };

// Google create: conferenceData with hangoutsMeet, version 1, invitations on, deduped valid attendees
log.length = 0;
let r = await createGoogleMeet(mk([{ status: 200, body: { id: "e1", hangoutLink: "https://meet.google.com/abc-defg-hij" } }]), "tok", input, "req-1");
assert.deepEqual(r, { url: "https://meet.google.com/abc-defg-hij", eventId: "e1" });
assert.ok(log[0].url.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all"));
assert.equal(log[0].auth, "Bearer tok");
assert.equal(log[0].body.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");
assert.equal(log[0].body.conferenceData.createRequest.requestId, "req-1");
assert.deepEqual(log[0].body.attendees, [{ email: "asha@x.test" }, { email: "panel@school.test" }]);
assert.equal(log[0].body.end.dateTime, "2026-12-05T05:15:00.000Z");
// no invitations: no attendees, no mail
log.length = 0;
await createGoogleMeet(mk([{ status: 200, body: { id: "e2", conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:1" }, { entryPointType: "video", uri: "https://meet.google.com/x" }] } } }]), "t", { ...input, invite: false }, "r");
assert.ok(log[0].url.endsWith("sendUpdates=none")); assert.equal(log[0].body.attendees, undefined);
// pending room: looked up once more
log.length = 0;
r = await createGoogleMeet(mk([{ status: 200, body: { id: "e3" } }, { status: 200, body: { id: "e3", hangoutLink: "https://meet.google.com/later" } }]), "t", input, "r");
assert.equal(r.url, "https://meet.google.com/later"); assert.equal(log[1].method, "GET");
// failures are plain messages
await assert.rejects(() => createGoogleMeet(mk([{ status: 403 }]), "t", input, "r"), /refused access/);
await assert.rejects(() => createGoogleMeet(mk([{ status: 200, body: { id: "e4" } }, { status: 200, body: { id: "e4" } }]), "t", input, "r"), /did not give a Meet link/);
await assert.rejects(() => createGoogleMeet(mk([{ status: 200, body: { id: "e5", hangoutLink: "http://insecure" } }, { status: 200, body: {} }]), "t", input, "r"), /did not give/);
// move and cancel
log.length = 0;
await moveGoogleMeet(mk([{ status: 200 }]), "t", "e1", input.startIso, 60, true);
assert.equal(log[0].method, "PATCH"); assert.ok(log[0].url.endsWith("/events/e1?sendUpdates=all")); assert.equal(log[0].body.end.dateTime, "2026-12-05T05:30:00.000Z");
log.length = 0;
await cancelGoogleMeet(mk([{ status: 204 }]), "t", "e1", false);
assert.equal(log[0].method, "DELETE"); assert.ok(log[0].url.endsWith("sendUpdates=none"));
await cancelGoogleMeet(mk([{ status: 410 }]), "t", "gone", true);   // already gone is fine
await assert.rejects(() => cancelGoogleMeet(mk([{ status: 500 }]), "t", "e", true), /error \(500\)/);
await assert.rejects(() => moveGoogleMeet(mk([{ status: 404 }]), "t", "e", input.startIso, 30, false), /error \(404\)/);

// Teams create: online meeting through a calendar event
log.length = 0;
r = await createTeamsMeet(mk([{ status: 201, body: { id: "AAMk1", onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/xyz" } } }]), "mt", input);
assert.deepEqual(r, { url: "https://teams.microsoft.com/l/meetup-join/xyz", eventId: "AAMk1" });
assert.equal(log[0].url, "https://graph.microsoft.com/v1.0/me/events");
assert.equal(log[0].body.isOnlineMeeting, true); assert.equal(log[0].body.onlineMeetingProvider, "teamsForBusiness");
assert.deepEqual(log[0].body.start, { dateTime: "2026-12-05T04:30:00", timeZone: "UTC" });
assert.equal(log[0].body.attendees.length, 2); assert.equal(log[0].body.attendees[0].emailAddress.address, "asha@x.test");
log.length = 0;
await createTeamsMeet(mk([{ status: 201, body: { id: "a", onlineMeeting: { joinUrl: "https://teams.microsoft.com/x" } } }]), "mt", { ...input, invite: false });
assert.deepEqual(log[0].body.attendees, []);
await assert.rejects(() => createTeamsMeet(mk([{ status: 201, body: { id: "a" } }]), "t", input), /did not give a Teams link/);
await assert.rejects(() => createTeamsMeet(mk([{ status: 401 }]), "t", input), /refused access/);
log.length = 0;
await moveTeamsMeet(mk([{ status: 200 }]), "t", "AAMk1", input.startIso, 30);
assert.equal(log[0].method, "PATCH"); assert.ok(log[0].url.endsWith("/me/events/AAMk1"));
log.length = 0;
await cancelTeamsMeet(mk([{ status: 202 }]), "t", "AAMk1", true);
assert.equal(log[0].method, "POST"); assert.ok(log[0].url.endsWith("/me/events/AAMk1/cancel"));
await cancelTeamsMeet(mk([{ status: 204 }]), "t", "AAMk1", false);
assert.equal(log[1].method, "DELETE");

// sign-in address and token refresh
const gu = new URL(meetAuthorizeUrl("google", "cid", "https://h.example/api/meetings/callback", "st"));
assert.equal(gu.searchParams.get("scope"), GOOGLE_MEET_SCOPE); assert.equal(gu.searchParams.get("access_type"), "offline");
const mu = new URL(meetAuthorizeUrl("microsoft", "cid", "https://h.example/api/meetings/callback", "st"));
assert.equal(mu.searchParams.get("scope"), MS_MEET_SCOPE); assert.equal(mu.hostname, "login.microsoftonline.com");
log.length = 0;
const f = async (url, init) => { log.push({ url, body: init.body }); return { ok: true, status: 200, json: async () => ({ access_token: "acc" }) }; };
assert.equal(await refreshMeetToken(f, "microsoft", "ref", { id: "i", secret: "s" }), "acc");
assert.ok(log[0].body.includes("scope=offline_access+Calendars.ReadWrite") && log[0].body.includes("grant_type=refresh_token"));
await assert.rejects(() => refreshMeetToken(async () => ({ ok: false, status: 400, json: async () => ({}) }), "google", "r", { id: "i", secret: "s" }), /no longer works/);

// form helpers
assert.equal(cleanSrc("NauKri!!"), "naukri"); assert.equal(cleanSrc("../../etc"), "etc"); assert.equal(cleanSrc("x".repeat(50)).length, 30); assert.equal(cleanSrc("!!!"), null); assert.equal(cleanSrc(5), null);
assert.equal(applyLink("https://a.test", "sch", 7, "LinkedIn"), "https://a.test/careers/sch/7?src=linkedin");
assert.equal(shortLink("https://a.test", "abcd2345"), "https://a.test/j/abcd2345");
assert.ok(embedSnippet("https://a.test", "sch", 7, 'Teacher "A" <b>').includes('<iframe src="https://a.test/careers/sch/embed/7"'));
assert.ok(!embedSnippet("https://a.test", "sch", 7, 'x" onload="evil').includes('onload="evil'));
assert.equal(sniffAnswerFile(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])), "application/pdf");
assert.equal(sniffAnswerFile(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0])), "image/jpeg");
assert.equal(sniffAnswerFile(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
assert.equal(sniffAnswerFile(Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0])), null);   // an .exe renamed
const p = questionsPayload([{ label: " Q ", help: "", kind: "short_text", required: true, options: ["a"], on_fail: "reject", ok_values: ["a"], min_num: "", max_num: "" },
  { label: "N", help: "", kind: "number", required: false, options: [], on_fail: "flag", ok_values: [], min_num: "2", max_num: "" }]);
assert.equal(p[0].on_fail, "none"); assert.deepEqual(p[0].options, []); assert.equal(p[0].label, "Q"); assert.equal(p[1].min_num, 2); assert.equal(p[1].max_num, null);
console.log("test-0311-meeting passed");
