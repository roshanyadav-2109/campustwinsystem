#!/usr/bin/env node
// Gradual release of one Worker (tracker item 33): the new version gets a share of the traffic, is watched, and only then
// gets all of it. Any step that looks worse goes straight back to the version that was live.
//
//   node deploy/release.mjs --dir apps/jobs [--steps 10,50,100] [--wait 120] [--build "npm run -s check"]
//                           [--do-mode immediate] [--dry-run]
// The watch writes its state once a minute, so keep --wait at 120 s or more (the default) for it to be seen at each step.
//   main app:  node deploy/release.mjs --dir . --build "rm -rf .open-next && npx opennextjs-cloudflare build && node scripts/patch-worker.mjs"
//
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (as for wrangler). Steps:
//   1. the live version is read (the release refuses to start while traffic is already split);
//   2. the build command runs (if given), then `wrangler versions upload` makes the new version (no traffic yet);
//   3. each step deploys new@N% old@(100-N)%, waits, and checks:
//        - errors of the new version against the old one in that window (Workers analytics, per version): it fails when the
//          new version's error share is over 1% and over twice the old one's (only once it has served 20 requests);
//        - the watch (eternity-watch's state in KV): no check that was green at the start may be red now;
//   4. a failed check deploys the old version at 100% and exits 1; otherwise the last step is 100%.
// Rules for code released this way: while two versions run side by side, each must read the other's queue messages and
// stored data (add fields, never rename or remove them in the same release). Durable Objects: by default their code moves
// to the new version when the deployment says so; --do-mode passes wrangler's --durable-objects-code-update-mode through.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes(`--${k}`);
const dir = path.resolve(opt("dir", "."));
const steps = opt("steps", "10,50,100").split(",").map(Number);
const waitS = Number(opt("wait", "120"));
const build = opt("build", "");
const doMode = opt("do-mode", "");
const dry = flag("dry-run");
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WATCH_KV = "10d49fcedeb04cea823005f03b032baa"; // eternity-watch's state ("state")
if (!ACCOUNT || !TOKEN) { console.error("set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID"); process.exit(2); }
if (!steps.length || steps.some((p) => !(p > 0 && p <= 100)) || steps.at(-1) !== 100) { console.error("--steps must end at 100"); process.exit(2); }

const name = (() => {
  for (const f of ["wrangler.jsonc", "wrangler.json"]) {
    try {
      const s = readFileSync(path.join(dir, f), "utf8");
      const m = s.match(/"name"\s*:\s*"([^"]+)"/);
      if (m) return m[1];
    } catch { /* next */ }
  }
  console.error(`no Worker name in ${dir}/wrangler.jsonc`); process.exit(2);
})();
const env = { ...process.env, WRANGLER_SEND_METRICS: "false" };
const wrangler = (...a) => execFileSync("npx", ["wrangler", ...a], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const log = (s) => console.log(`[release ${name}] ${new Date().toISOString().slice(11, 19)} ${s}`);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function cf(pathname, init = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${pathname}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  return r;
}

async function liveVersion() {
  const r = await cf(`/accounts/${ACCOUNT}/workers/scripts/${name}/deployments`);
  const j = await r.json();
  const d = j.result?.deployments?.[0];
  if (!d) throw new Error(`no deployment found for ${name}`);
  if (d.versions.length !== 1 || d.versions[0].percentage !== 100) {
    throw new Error(`traffic is already split (${d.versions.map((v) => `${v.version_id.slice(0, 8)}@${v.percentage}%`).join(" ")}): finish or undo that release first`);
  }
  return d.versions[0].version_id;
}

async function watchState() {
  const r = await cf(`/accounts/${ACCOUNT}/storage/kv/namespaces/${WATCH_KV}/values/state`);
  if (!r.ok) return null;
  try {
    const s = await r.json();
    const out = {};
    // { at, checks: { home: { ok, fails, since, ms, detail, alerted }, ... } }, written once a minute
    for (const [k, v] of Object.entries(s?.checks ?? {})) if (v && typeof v === "object" && "ok" in v) out[k] = !!v.ok;
    return out;
  } catch { return null; }
}

async function byVersion(since) {
  const q = `query($a:String!,$s:Time!,$e:Time!,$n:String!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$s,datetime_leq:$e,scriptName:$n}){sum{requests errors} dimensions{scriptVersion}}}}}`;
  const r = await cf("/graphql", { method: "POST", body: JSON.stringify({ query: q, variables: { a: ACCOUNT, s: since.toISOString(), e: new Date().toISOString(), n: name } }) });
  const j = await r.json();
  const rows = j.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
  const out = {};
  for (const x of rows) {
    const v = x.dimensions.scriptVersion;
    out[v] ??= { requests: 0, errors: 0 };
    out[v].requests += x.sum.requests; out[v].errors += x.sum.errors;
  }
  return out;
}

function deploy(specs, message) {
  const a = ["versions", "deploy", ...specs, "--yes", "--message", message];
  if (doMode) a.push("--durable-objects-code-update-mode", doMode);
  if (dry) { log(`(dry run) wrangler ${a.join(" ")}`); return; }
  wrangler(...a);
}

async function main() {
  const old = await liveVersion();
  const greenAtStart = await watchState();
  log(`live version ${old}; watch: ${greenAtStart ? Object.entries(greenAtStart).map(([k, v]) => `${k}=${v ? "ok" : "RED"}`).join(" ") : "not readable"}`);

  if (build) { log(`build: ${build}`); execFileSync("sh", ["-c", build], { cwd: dir, env, stdio: "inherit" }); }
  let next;
  if (dry) { next = "00000000-dry-run"; log("(dry run) no version uploaded"); }
  else {
    const out = wrangler("versions", "upload", "--message", `release ${new Date().toISOString()}`);
    next = out.match(/Worker Version ID:\s*([0-9a-f-]{36})/)?.[1];
    if (!next) { console.error(out); throw new Error("no version id in the upload output"); }
    log(`uploaded ${next} (no traffic yet)`);
  }

  const back = (why) => {
    log(`FAILED: ${why}. Back to ${old} at 100%.`);
    deploy([`${old}@100%`], `release undone: ${why}`.slice(0, 100));
    process.exit(1);
  };

  for (const p of steps) {
    deploy(p === 100 ? [`${next}@100%`] : [`${next}@${p}%`, `${old}@${100 - p}%`], `release ${p}%`);
    log(`${next.slice(0, 8)} at ${p}%`);
    if (p === 100 || dry) continue;
    const since = new Date();
    await sleep(waitS * 1000);
    const v = await byVersion(since);
    const n = v[next] ?? { requests: 0, errors: 0 }, o = v[old] ?? { requests: 0, errors: 0 };
    const rn = n.requests ? n.errors / n.requests : 0, ro = o.requests ? o.errors / o.requests : 0;
    log(`window ${waitS}s: new ${n.errors}/${n.requests} errors, old ${o.errors}/${o.requests}`);
    if (n.requests >= 20 && rn > 0.01 && rn > 2 * ro) back(`new version errors ${(rn * 100).toFixed(1)}% vs ${(ro * 100).toFixed(1)}%`);
    if (n.requests < 20) log("fewer than 20 requests reached the new version in the window: errors not judged");
    const w = await watchState();
    if (greenAtStart && w) {
      const red = Object.keys(greenAtStart).filter((k) => greenAtStart[k] && w[k] === false);
      if (red.length) back(`watch turned red: ${red.join(", ")}`);
    }
  }
  log(`done: ${next} at 100% (undo: npx wrangler versions deploy ${old}@100% --yes, in ${path.relative(process.cwd(), dir) || "."})`);
}

main().catch((e) => { console.error(`[release ${name}] ${e.message}`); process.exit(1); });
