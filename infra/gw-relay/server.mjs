// Gateway relay: server calls from Eternity apps to payment gateways leave from one fixed address (see README.md).
// No dependencies. Never logs bodies, paths, queries or headers: only time, target host, status and duration.
import { createServer } from "node:http";
import { request } from "node:https";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const SECRET = process.env.GW_RELAY_SECRET ?? "";
if (SECRET.length < 32) { console.error("GW_RELAY_SECRET is missing or too short"); process.exit(1); }

export const ALLOWED = new Set([
  "api.razorpay.com",
  "api.cashfree.com", "sandbox.cashfree.com",
  "info.payu.in", "test.payu.in", "secure.payu.in",
  "dashboard.easebuzz.in", "testdashboard.easebuzz.in", "pay.easebuzz.in", "testpay.easebuzz.in",
  "api.ccavenue.com", "apitest.ccavenue.com",
  "smartgateway.hdfc.bank.in", "smartgateway.hdfcuat.bank.in",
  "secure.paytmpayments.com", "securestage.paytmpayments.com",
  "merchant-api.sabpaisa.in", "staging-sb-merchant-api.sabpaisa.in",
  "api.instamojo.com", "test.instamojo.com",
]);
const PORT = Number(process.env.PORT ?? 8080);
const MAX_BODY = 2 * 1024 * 1024, MAX_ANSWER = 10 * 1024 * 1024, TIMEOUT = 30_000, SKEW = 60;
const PER_MINUTE = Number(process.env.RATE_PER_MINUTE ?? 1200), BAD_PER_MINUTE = 60;

const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];
// never passed on to the gateway: relay headers, and what Caddy and Cloudflare add about the caller
const DROP = new Set([...HOP, "host", "content-length", "accept-encoding", "expect", "forwarded", "via", "x-real-ip", "true-client-ip", "cdn-loop"]);
const dropped = (name) => DROP.has(name) || name.startsWith("x-relay-") || name.startsWith("x-forwarded-") || name.startsWith("cf-");

let window = 0, used = 0;
const bad = new Map();
function tick() {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== window) { window = m; used = 0; bad.clear(); }
}

const log = (host, status, started) => console.log(`${new Date().toISOString()} ${host} ${status} ${Date.now() - started}ms`);
function refuse(res, status, why, host, started) {
  log(host, status, started);
  res.writeHead(status, { "content-type": "application/json", "x-relay-error": "1", ...(status === 429 ? { "retry-after": "5" } : {}) });
  res.end(JSON.stringify({ error: why }));
}

createServer((req, res) => {
  const started = Date.now();
  if (req.url === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
  if (req.url !== "/forward") { res.writeHead(404); return res.end(); }
  if (req.method !== "GET" && req.method !== "POST") return refuse(res, 405, "method not allowed", "-", started);

  tick();
  const from = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",").pop().trim();
  if ((bad.get(from) ?? 0) >= BAD_PER_MINUTE) return refuse(res, 429, "too many refused requests", "-", started);
  const reject = (status, why, host = "-") => { bad.set(from, (bad.get(from) ?? 0) + 1); req.resume(); refuse(res, status, why, host, started); };

  const time = String(req.headers["x-relay-time"] ?? ""), sign = String(req.headers["x-relay-sign"] ?? ""), target = String(req.headers["x-relay-target"] ?? "");
  if (!/^\d{1,12}$/.test(time) || !/^[0-9a-f]{64}$/.test(sign) || !target) return reject(401, "unsigned");
  if (Math.abs(Date.now() / 1000 - Number(time)) > SKEW) return reject(401, "time is out");

  const chunks = [];
  let size = 0, over = false;
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_BODY) { if (!over) { over = true; refuse(res, 413, "body too large", "-", started); } return; }
    chunks.push(c);
  });
  req.on("error", () => {});
  req.on("end", () => {
    if (over) return;
    const body = Buffer.concat(chunks);
    const want = createHmac("sha256", SECRET).update(`${time}\n${req.method}\n${target}\n${createHash("sha256").update(body).digest("hex")}`).digest();
    if (!timingSafeEqual(want, Buffer.from(sign, "hex"))) return reject(401, "bad signature");
    let url;
    try { url = new URL(target); } catch { return reject(403, "bad target"); }
    if (url.protocol !== "https:" || url.username || url.password || url.port || !ALLOWED.has(url.hostname)) return reject(403, "target not allowed", url.hostname || "-");
    if (++used > PER_MINUTE) return refuse(res, 429, "rate limit", url.hostname, started);
    forward(req, res, url, body, started);
  });
}).listen(PORT, "0.0.0.0", () => console.log(`gw-relay on ${PORT}`));

function forward(req, res, url, body, started) {
  const listed = String(req.headers.connection ?? "").toLowerCase().split(",").map((s) => s.trim());
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!dropped(k) && !listed.includes(k)) headers[k] = v;
  headers["accept-encoding"] = "identity";
  if (body.length || req.method === "POST") headers["content-length"] = String(body.length);

  let done = false;
  const fail = (status, why) => { if (done) return; done = true; clearTimeout(timer); out.destroy(); refuse(res, status, why, url.hostname, started); };
  // family 4: the address the gateways allow is the server's IPv4 one
  const out = request(url, { method: req.method, headers, family: 4 }, (answer) => {
    const chunks = [];
    let size = 0;
    answer.on("data", (c) => { size += c.length; if (size > MAX_ANSWER) return fail(502, "answer too large"); chunks.push(c); });
    answer.on("error", () => fail(502, "gateway connection broke"));
    answer.on("end", () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const h = {};
      for (const [k, v] of Object.entries(answer.headers)) if (!HOP.includes(k) && k !== "content-length" && k !== "x-relay-error") h[k] = v;
      const data = Buffer.concat(chunks);
      h["content-length"] = String(data.length);
      log(url.hostname, answer.statusCode, started);
      res.writeHead(answer.statusCode, h);
      res.end(data);
    });
  });
  const timer = setTimeout(() => fail(504, "gateway timed out"), TIMEOUT);
  out.on("error", () => fail(502, "gateway could not be reached"));
  out.end(body);
}

process.on("SIGTERM", () => process.exit(0));
