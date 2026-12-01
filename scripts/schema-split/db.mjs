// Tiny Management-API SQL helper shared by the schema-split scripts. Needs SUPABASE_REF + SUPABASE_ACCESS_TOKEN
// (`set -a; . ./.env.tokens.local; set +a`).
export const REF = process.env.SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN (source .env.tokens.local)"); process.exit(1); }
export async function q(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await res.text();
  if (!res.ok) throw new Error(`SQL failed (${res.status}): ${t.slice(0, 2000)}`);
  return JSON.parse(t);
}
export async function api(path, init = {}) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}${path}`, {
    ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const t = await res.text();
  if (!res.ok) throw new Error(`API ${path} failed (${res.status}): ${t.slice(0, 500)}`);
  return t ? JSON.parse(t) : null;
}
export const sqlLit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
/** Like q() but never throws on SQL errors: { ok, status, text } with the full response text. */
export async function qRaw(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  return { ok: res.ok, status: res.status, text: await res.text() };
}
