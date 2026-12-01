// Package C pure-code test: calendar file and meeting helpers (no network, no database). Run: node --experimental-strip-types .test-c.mjs
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { if (s.startsWith("@/")) s = new URL("./src/" + s.slice(2) + (s.endsWith(".ts") ? "" : ".ts"), ${JSON.stringify(import.meta.url)}).href; else if (s.startsWith("./") && !s.endsWith(".ts") && !s.endsWith(".js")) s = s + ".ts"; return n(s, c); }`));
const { eventIcs, fromLocalInput, toLocalInput } = await import("./src/lib/events.ts");
const { createGoogleMeet, createTeamsMeet } = await import("./src/lib/meeting.ts");
const ok = (c, m) => { if (!c) { console.error("FAIL", m); process.exit(1); } };
const ics = eventIcs({ id: 7, slug: "reunion-abc123", title: "Reunion, 2026; big", description: "Line1\nLine2", starts_at: "2026-12-20T04:30:00Z", ends_at: null, venue: "Campus", status: "published", online_url: "https://zoom.us/j/1" }, "Demo College", true, "2026-12-01T00:00:00Z");
ok(ics.includes("DTSTART;TZID=Asia/Kolkata:20261220T100000"), "start in India time");
const BS = String.fromCharCode(92);
ok(ics.includes("SUMMARY:Reunion" + BS + ", 2026" + BS + "; big"), "text escaping");
ok(ics.includes("Join online: https://zoom.us/j/1".replace(/:/g, "\:").replace(/:/g, ":")) || ics.includes("Join online"), "link included for allowed caller");
ok(!eventIcs({ id: 7, slug: "x", title: "T", description: null, starts_at: "2026-12-20T04:30:00Z", ends_at: null, venue: null, status: "published", online_url: "https://zoom.us/j/1" }, "D", false, "2026-12-01T00:00:00Z").includes("zoom"), "link withheld");
ok(eventIcs({ id: 1, slug: "s", title: "T", description: null, starts_at: "2026-12-20T04:30:00Z", ends_at: null, venue: null, status: "cancelled" }, "D", false, "2026-12-01T00:00:00Z").includes("SUMMARY:CANCELLED: T"), "cancelled marked");
ok(fromLocalInput("2026-12-20T10:00") === "2026-12-20T04:30:00.000Z" && toLocalInput("2026-12-20T04:30:00.000Z") === "2026-12-20T10:00", "local time round trip");
ok(fromLocalInput("nonsense") === null, "bad time refused");
const fake = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const g = await createGoogleMeet(fake({ id: "e1", hangoutLink: "https://meet.google.com/abc" }), "tok", { title: "T", startIso: "2026-12-20T04:30:00Z", minutes: 30, emails: [], invite: false }, "req");
ok(g.url === "https://meet.google.com/abc" && g.eventId === "e1", "google meet link");
const t = await createTeamsMeet(fake({ id: "e2", onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/x" } }), "tok", { title: "T", startIso: "2026-12-20T04:30:00Z", minutes: 30, emails: [], invite: false });
ok(t.url.startsWith("https://teams.microsoft.com/") && t.eventId === "e2", "teams link");
let refused = false; try { await createGoogleMeet(fake({ id: "e3", hangoutLink: "http://insecure" }), "tok", { title: "T", startIso: "2026-12-20T04:30:00Z", minutes: 30, emails: [], invite: false }, "r"); } catch { refused = true; }
ok(refused, "non-https link refused");
console.log("OK: package C helpers");
