// Node test for the directory mapping and paging, with the network mocked. Run: node scripts/test-0310-directory.mjs
import assert from "node:assert/strict";
import { mapGoogleUser, mapMicrosoftUser, listGoogleUsers, listMicrosoftUsers, refreshAccessToken, authorizeUrl, GOOGLE_SCOPE } from "../apps/hr/src/lib/directory.ts";

assert.deepEqual(mapGoogleUser({ id: "1", primaryEmail: "Asha@Acme.IN", name: { fullName: "Asha K" }, suspended: false,
  organizations: [{ title: "Old", department: "X" }, { title: "Teacher", department: "Science", primary: true }], relations: [{ type: "assistant", value: "z@acme.in" }, { type: "manager", value: "Boss@acme.in" }] }),
  { ext_id: "1", email: "asha@acme.in", name: "Asha K", department: "Science", title: "Teacher", manager_email: "boss@acme.in", active: true });
assert.equal(mapGoogleUser({ id: "2", primaryEmail: "s@acme.in", suspended: true }).active, false);
assert.equal(mapGoogleUser({ id: "3", primaryEmail: "a@acme.in", archived: true }).active, false);
assert.equal(mapGoogleUser({ id: "4", primaryEmail: "nope" }), null);
assert.equal(mapGoogleUser({ id: "5", primaryEmail: "a@b.in", relations: [{ type: "manager", value: "not-an-email" }] }).manager_email, null);

assert.deepEqual(mapMicrosoftUser({ id: "m1", displayName: "Ravi", mail: null, userPrincipalName: "ravi@acme.onmicrosoft.com", department: "HR", jobTitle: "Exec", accountEnabled: true, manager: { mail: "Boss@acme.in" } }),
  { ext_id: "m1", email: "ravi@acme.onmicrosoft.com", name: "Ravi", department: "HR", title: "Exec", manager_email: "boss@acme.in", active: true });
assert.equal(mapMicrosoftUser({ id: "m2", userPrincipalName: "guest_x.com#EXT#@acme.onmicrosoft.com" }), null);
assert.equal(mapMicrosoftUser({ id: "m3", mail: "d@acme.in", accountEnabled: false }).active, false);

// Google paging: two pages, token passed on, bearer header sent
const seen = [];
const gf = async (url, init) => {
  seen.push({ url, auth: init?.headers?.Authorization });
  const second = url.includes("pageToken=p2");
  return { ok: true, status: 200, json: async () => second ? { users: [{ id: "b", primaryEmail: "b@x.in" }] } : { users: [{ id: "a", primaryEmail: "a@x.in" }], nextPageToken: "p2" } };
};
const g = await listGoogleUsers(gf, "tok");
assert.equal(g.users.length, 2); assert.ok(g.complete);
assert.ok(seen[0].url.startsWith("https://admin.googleapis.com/admin/directory/v1/users?") && seen[0].url.includes("customer=my_customer"));
assert.equal(seen[1].auth, "Bearer tok");
// over the cap: marked incomplete (so nobody is flagged as missing)
const big = async () => ({ ok: true, status: 200, json: async () => ({ users: Array.from({ length: 10 }, (_, i) => ({ id: "i" + i, primaryEmail: `u${i}@x.in` })), nextPageToken: "n" }) });
const capped = await listGoogleUsers(big, "t", 15);
assert.equal(capped.users.length, 15); assert.equal(capped.complete, false);
await assert.rejects(() => listGoogleUsers(async () => ({ ok: false, status: 403, json: async () => ({}) }), "t"), /refused access/);

// Microsoft paging follows nextLink only on graph.microsoft.com
let n = 0;
const mf = async () => { n++; return { ok: true, status: 200, json: async () => n === 1 ? { value: [{ id: "1", mail: "a@x.in" }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/users?$skiptoken=1" } : { value: [{ id: "2", mail: "b@x.in" }] } }; };
assert.equal((await listMicrosoftUsers(mf, "t")).users.length, 2);
await assert.rejects(() => listMicrosoftUsers(async () => ({ ok: true, status: 200, json: async () => ({ value: [], "@odata.nextLink": "https://evil.example/steal" }) }), "t"), /Unexpected paging/);

// token refresh (mock)
let posted;
const tok = await refreshAccessToken(async (u, i) => { posted = { u, b: i.body }; return { ok: true, status: 200, json: async () => ({ access_token: "AT" }) }; }, "google", "RT", { id: "cid", secret: "sec" });
assert.equal(tok, "AT"); assert.ok(posted.u === "https://oauth2.googleapis.com/token" && posted.b.includes("grant_type=refresh_token"));
await assert.rejects(() => refreshAccessToken(async () => ({ ok: false, status: 400, json: async () => ({}) }), "microsoft", "RT", { id: "c", secret: "s" }), /Connect it again/);

// authorize URLs ask for read-only scopes only
const gu = new URL(authorizeUrl("google", "cid", "https://h/cb", "st"));
assert.equal(gu.searchParams.get("scope"), GOOGLE_SCOPE); assert.equal(gu.searchParams.get("access_type"), "offline");
const mu = new URL(authorizeUrl("microsoft", "cid", "https://h/cb", "st"));
assert.equal(mu.searchParams.get("scope"), "offline_access User.Read.All");
console.log("test-0310-directory OK");
