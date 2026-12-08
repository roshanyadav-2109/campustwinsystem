// QA group builder: shared helpers (database over SSH, the sign-in server's admin API, the logins file).
// Nothing here prints a password, key or token.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const KEY = path.join(process.env.USERPROFILE || process.env.HOME || "", ".ssh", "quizspace_vps");
const HOST = "root@62.72.29.5";
const SSH = ["-i", KEY, "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30"];

export const TARGETS = {
  // sandbox: the throwaway copy (no internet, jobs off); its sign-in server is reached through an SSH tunnel
  sandbox: { container: "eternity-sbx-db", authContainer: "eternity-sbx-auth", tunnelPort: 19999 },
  // live: the Hostinger database; sign-in through the public address
  live: { container: "eternity-db", authUrl: null },
};

export function env() {
  const txt = readFileSync(path.join(ROOT, ".env.production.local"), "utf8");
  const get = (k) => (txt.match(new RegExp(`^${k}=(.*)$`, "m")) || [])[1]?.trim().replace(/^"|"$/g, "");
  return { url: get("NEXT_PUBLIC_SUPABASE_URL"), anon: get("NEXT_PUBLIC_SUPABASE_ANON_KEY"), service: get("SUPABASE_SERVICE_ROLE_KEY") };
}

// Runs SQL text in the target database as `postgres` (as migrate.sh does), stopping at the first error.
// Returns stdout. The SQL goes over stdin, never on a command line.
export function psql(target, sql, { quiet = true, user = "postgres" } = {}) {
  const t = TARGETS[target];
  const args = [...SSH, HOST, `docker exec -i ${t.container} psql -X -U ${user} -d postgres -v ON_ERROR_STOP=1 ${quiet ? "-q" : ""} -At -F '|'`];
  const r = spawnSync("ssh", args, { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    const err = new Error(`psql failed (${target}): ${(r.stderr || "").slice(0, 1500)}`);
    err.stdout = r.stdout;
    throw err;
  }
  return r.stdout;
}

export function sh(cmd) {
  const r = spawnSync("ssh", [...SSH, HOST, cmd], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ssh failed: ${(r.stderr || "").slice(0, 2000)}`);
  return r.stdout;
}

// SQL literal of any JSON value (dollar-quoted, tag chosen so it cannot appear in the text).
export function jlit(v) {
  const s = JSON.stringify(v);
  let tag = "j";
  while (s.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${s}$${tag}$::jsonb`;
}

// --------------------------------------------------------------------------- sign-in server (GoTrue admin API)
export async function authClient(target) {
  const e = env();
  if (target === "live") {
    return makeAuth(`${e.url}/auth/v1`, e.service, () => {});
  }
  // sandbox: tunnel the laptop's port to the sandbox sign-in container (its network has no published ports)
  const t = TARGETS.sandbox;
  const ip = sh(`docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' ${t.authContainer}`).trim();
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) throw new Error("sandbox sign-in server is not running (docker start eternity-sbx-auth)");
  const child = spawn("ssh", [...SSH, "-N", "-L", `${t.tunnelPort}:${ip}:9999`, HOST], { stdio: "ignore" });
  const base = `http://127.0.0.1:${t.tunnelPort}`;
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) break; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return makeAuth(base, e.service, () => child.kill());
}

function makeAuth(base, key, close) {
  const h = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
  return {
    base, close,
    async createUser(u) {
      const r = await fetch(`${base}/admin/users`, { method: "POST", headers: h, body: JSON.stringify(u) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { error: `${r.status} ${j.msg || j.message || j.error_description || j.error || ""}`.trim() };
      return { id: j.id };
    },
    async updateUser(id, patch) {
      const r = await fetch(`${base}/admin/users/${id}`, { method: "PUT", headers: h, body: JSON.stringify(patch) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); return { error: `${r.status} ${j.msg || j.message || ""}` }; }
      return { ok: true };
    },
    async deleteUser(id) {
      const r = await fetch(`${base}/admin/users/${id}`, { method: "DELETE", headers: h });
      return r.ok || r.status === 404;
    },
  };
}

// Runs fn over items with a few at a time.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// --------------------------------------------------------------------------- passwords (local, gitignored file only)
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function newPassword() {
  const b = randomBytes(18);
  let s = "";
  for (const x of b) s += ALPHA[x % ALPHA.length];
  return `${s.slice(0, 6)}-${s.slice(6, 12)}-${s.slice(12, 18)}`;
}

export function secretsPath(target) {
  // live passwords live in the repo root's gitignored file; sandbox ones never enter the repo folder
  return target === "live" ? path.join(ROOT, "qa-logins.local.json")
    : path.join(process.env.TEMP || process.env.TMPDIR || "/tmp", "qa-logins.sandbox.json");
}
export function loadSecrets(target) {
  const p = secretsPath(target);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { passwords: {} };
}
export function saveSecrets(target, s) {
  if (target === "live") {
    const r = spawnSync("git", ["check-ignore", "-q", "qa-logins.local.json"], { cwd: ROOT });
    if (r.status !== 0) throw new Error("qa-logins.local.json is not gitignored: refusing to write passwords");
  }
  writeFileSync(secretsPath(target), JSON.stringify(s, null, 1), { mode: 0o600 });
}
