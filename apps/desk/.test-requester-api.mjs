// Contract test for the requester API; acts as the mock CampusTwin client (package G will do the same from the real dashboard).
// Usage: DESK_URL=https://desk.campustwin.org DESK_KEY=drk_<id>.<secret> node apps/desk/.test-requester-api.mjs
// Make the key in Settings > Requester API. Creates one request for person "TEST-PERSON-1" in the key's organisation.
import { createHash, createHmac, randomUUID } from "node:crypto";

const base = process.env.DESK_URL ?? "http://localhost:3700";
const key = process.env.DESK_KEY ?? "";
const m = /^drk_(\d+)\.([0-9a-f]{48})$/.exec(key);
if (!m) { console.error("Set DESK_KEY=drk_<id>.<secret>"); process.exit(1); }
const [, id, secret] = m;
const signingKey = createHash("sha256").update(secret).digest("hex");
const sha = (s) => createHash("sha256").update(s).digest("hex");

async function call(method, path, { query = {}, body } = {}) {
  const ts = String(Math.floor(Date.now() / 1000));
  const raw = body ? JSON.stringify(body) : "";
  const q = Object.entries(query).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const full = `/api/requester/v1${path}`;
  const sig = createHmac("sha256", signingKey).update(`${ts}\n${method}\n${full}\n${q}\n${sha(raw)}`).digest("hex");
  const headers = { "X-Desk-Key": id, "X-Desk-Timestamp": ts, "X-Desk-Signature": sig, "Content-Type": "application/json" };
  if (method === "POST") headers["Idempotency-Key"] = body?.__idem ?? randomUUID();
  const r = await fetch(`${base}${full}${q ? `?${q}` : ""}`, { method, headers, body: method === "POST" ? raw : undefined });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
}
const ok = (c, msg) => { if (!c) { console.error("FAIL", msg); process.exitCode = 1; } else console.log("ok  ", msg); };
const P = "TEST-PERSON-1";

const types = await call("GET", "/types");
ok(types.status === 200 && Array.isArray(types.body.types), "types listed");
const ty = types.body.types?.[0];
ok(!!ty, "at least one public type");

const bad = await fetch(`${base}/api/requester/v1/types`, { headers: { "X-Desk-Key": id, "X-Desk-Timestamp": String(Math.floor(Date.now() / 1000)), "X-Desk-Signature": "0".repeat(64) } });
ok(bad.status === 401, "bad signature refused");
const noIdem = await (async () => { const ts = String(Math.floor(Date.now() / 1000)); const raw = "{}"; const sig = createHmac("sha256", signingKey).update(`${ts}\nPOST\n/api/requester/v1/tickets\n\n${sha(raw)}`).digest("hex");
  return fetch(`${base}/api/requester/v1/tickets`, { method: "POST", headers: { "X-Desk-Key": id, "X-Desk-Timestamp": ts, "X-Desk-Signature": sig }, body: raw }); })();
ok(noIdem.status === 400, "POST without Idempotency-Key refused");

if (ty) {
  const answers = {};
  for (const f of ty.fields) if (f.required) answers[f.key] = f.kind === "select" ? f.options[0] : f.kind === "date" ? "2026-01-01" : f.kind === "number" ? 1 : "test";
  const idem = randomUUID();
  const body = { type_id: ty.id, subject: "API contract test", description: "Created by .test-requester-api.mjs", answers, requester: { person_ref: P, name: "Test Person", kind: "student" }, __idem: idem };
  const { __idem, ...clean } = body;
  const a = await (async () => { const ts = String(Math.floor(Date.now() / 1000)); const raw = JSON.stringify(clean); const sig = createHmac("sha256", signingKey).update(`${ts}\nPOST\n/api/requester/v1/tickets\n\n${sha(raw)}`).digest("hex");
    const send = () => fetch(`${base}/api/requester/v1/tickets`, { method: "POST", headers: { "X-Desk-Key": id, "X-Desk-Timestamp": ts, "X-Desk-Signature": sig, "Idempotency-Key": idem }, body: raw });
    const r1 = await send(); const j1 = await r1.json(); const r2 = await send(); return { r1, j1, r2, j2: await r2.json() }; })();
  ok(a.r1.status === 201 && /^[A-Z]{2,6}-\d{2}-\d{7}$/.test(a.j1.ref), `created ${a.j1.ref}`);
  ok(a.r2.headers.get("idempotent-replay") === "true" && a.j2.ref === a.j1.ref, "same Idempotency-Key replays the first answer");
  const list = await call("GET", "/tickets", { query: { person_ref: P } });
  ok(list.body.rows?.some((r) => r.ref === a.j1.ref), "request is in the person's list");
  const other = await call("GET", `/tickets/${a.j1.ref}`, { query: { person_ref: "SOMEONE-ELSE" } });
  ok(other.status === 404, "another person cannot open it");
  const one = await call("GET", `/tickets/${a.j1.ref}`, { query: { person_ref: P } });
  ok(one.status === 200 && one.body.ref === a.j1.ref && !JSON.stringify(one.body).includes("internal"), "detail without internal content");
  const rep = await call("POST", `/tickets/${a.j1.ref}/reply`, { body: { person_ref: P, body: "A follow-up from the contract test" } });
  ok(rep.status === 201, "reply accepted");
  const broken = a.j1.ref.slice(0, -1) + ((Number(a.j1.ref.slice(-1)) + 1) % 10);
  ok((await call("GET", `/tickets/${broken}`, { query: { person_ref: P } })).status === 404, "mistyped reference (bad check digit) not found");
}
