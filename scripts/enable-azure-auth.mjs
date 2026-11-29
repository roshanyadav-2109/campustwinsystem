// Turn on "Sign in with Microsoft" in Supabase Auth (the Azure provider), so the
// ID tokens /auth/microsoft/callback hands over are accepted.
// Runs only once the Microsoft (Entra) app exists: MS_CLIENT_ID and MS_CLIENT_SECRET set.
// Usage (repo root):  set -a; . ./.env.tokens.local; set +a; MS_CLIENT_ID=... MS_CLIENT_SECRET=... node scripts/enable-azure-auth.mjs
const REF = process.env.SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const ID = process.env.MS_CLIENT_ID;
const SECRET = process.env.MS_CLIENT_SECRET;
if (!ID || !SECRET) { console.log("MS_CLIENT_ID / MS_CLIENT_SECRET not set: nothing to do yet."); process.exit(0); }
if (!REF || !TOKEN) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN (from .env.tokens.local)."); process.exit(1); }

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
  method: "PATCH",
  headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  // "common": work, school and personal Microsoft accounts from any organisation
  body: JSON.stringify({ external_azure_enabled: true, external_azure_client_id: ID, external_azure_secret: SECRET,
    external_azure_url: "https://login.microsoftonline.com/common" }),
});
console.log(res.ok ? "Microsoft sign-in is on in Supabase Auth." : `FAILED ${res.status}: ${(await res.text()).slice(0, 300)}`);
process.exit(res.ok ? 0 : 1);
