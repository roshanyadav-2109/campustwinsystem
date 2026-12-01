// Package E smoke test against a running Desk (local dev or deployed): the open API, public knowledge base and OpenAPI file.
//   DESK_URL=https://desk.campustwin.org DESK_KEY=edk_... DESK_CODE=<public code> node apps/desk/.test-e.mjs
// The key needs tickets:read, tickets:write, articles:read. It creates one ticket (external_ref is reused, so reruns create nothing new).
const base = (process.env.DESK_URL ?? "http://localhost:3000").replace(/\/$/, "");
const key = process.env.DESK_KEY, code = process.env.DESK_CODE;
if (!key) { console.error("Set DESK_KEY"); process.exit(1); }
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error("FAIL", m); } else console.log("ok  ", m); };
const call = (m, p, body, h = {}) => fetch(base + "/api/v1" + p, { method: m, headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", ...h }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null), h: r.headers }));

let r = await fetch(base + "/api/v1/whoami"); ok(r.status === 401, "no key is 401");
r = await call("GET", "/whoami"); ok(r.s === 200 && r.j?.organisation, "whoami");
r = await call("GET", "/ticket-types"); ok(r.s === 200 && Array.isArray(r.j?.data), "ticket types");
const type = r.j?.data?.[0]?.id;
r = await call("POST", "/tickets", { subject: "API smoke test", description: "Created by .test-e.mjs", requester_name: "Smoke Test", external_ref: "smoke-1", source_product: "smoke", ...(type ? { type_id: type } : {}) });
ok(r.s === 201 || r.s === 409, "create or already there: " + r.s);
const id = r.j?.data?.id;
r = await call("GET", "/tickets/" + id); ok(r.s === 200 && r.j?.data?.subject === "API smoke test", "read it back");
ok(!JSON.stringify(r.j).includes("INTERNAL"), "no internal notes");
r = await call("GET", "/tickets?limit=1"); ok(r.s === 200 && r.h.get("x-ratelimit-remaining") !== null, "list and rate headers");
r = await call("GET", "/articles"); ok(r.s === 200 || r.s === 403, "articles list: " + r.s);
r = await fetch(base + "/api/v1/openapi.json"); ok(r.status === 200 && (await r.json()).openapi, "openapi file");
if (code) {
  r = await fetch(`${base}/help/${code}/kb`); ok(r.status === 200, "public kb page");
  r = await fetch(`${base}/help/${code}/kb/suggest?text=fee%20receipt`); ok(r.status === 200 && Array.isArray(await r.json()), "suggest route");
  r = await fetch(`${base}/help/${code}/kb/not-an-article`); ok(r.status === 404, "unknown article is 404");
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
