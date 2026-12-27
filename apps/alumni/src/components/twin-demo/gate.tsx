import { TwinDemo, type TwinCtx } from "./twin-demo";

// Investor demo only: the Eternity apps' server-side demo check before Twin AI and Twin Agent render in the sidebar (CampusTwin
// uses src/lib/sandbox.ts instead). All three must pass, as there: the build flag (inlined: a live build returns at once), the
// demo's own database address, and the database's own answer (public.eternity_sandbox_marker(), demo database only, service key).
const IS_SANDBOX_BUILD = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";
const SANDBOX_DB_HOST = "db-sbx.campustwin.org";
let kept: { at: number; ok: boolean } | null = null;

async function demoReady(): Promise<boolean> {
  if (!IS_SANDBOX_BUILD) return false;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  try { if (new URL(url).hostname !== SANDBOX_DB_HOST) return false; } catch { return false; }
  if (kept && Date.now() - kept.at < 60_000) return kept.ok;
  let ok = false;
  try {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (key) {
      const r = await fetch(`${url}/rest/v1/rpc/eternity_sandbox_marker`, {
        method: "POST", cache: "no-store",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "public" }, body: "{}",
      });
      const v: unknown = r.ok ? await r.json() : null;
      ok = typeof v === "string" && v.startsWith("eternity-sandbox:");
    }
  } catch { ok = false; }
  kept = { at: Date.now(), ok };
  return ok;
}

export async function TwinDemoGate({ ctx, variant }: { ctx: TwinCtx; variant?: "list" | "rail" | "top" | "bar" }) {
  if (!IS_SANDBOX_BUILD || !(await demoReady())) return null;
  return <TwinDemo ctx={ctx} variant={variant} />;
}
