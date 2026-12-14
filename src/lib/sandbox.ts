import "server-only";
// The DEMO environment (deploy/eternity-db/README.md, "The demo environment"): <slug>-sbx.campustwin.org, console-sbx,
// finance-sbx, ... on its own database (db-sbx.campustwin.org). Its one-click demo sign-in (src/app/sandbox) must be
// impossible on live, so three independent checks must ALL pass, every time:
//   1. the build flag NEXT_PUBLIC_ETERNITY_SANDBOX=1, set only by .github/workflows/deploy-sandbox.yml (inlined at build:
//      on a live build the code below is dead and the page is a 404);
//   2. the database address this build talks to is the demo's own (a live build points at live's);
//   3. the database itself says it is the demo: public.eternity_sandbox_marker() exists only there (deploy/eternity-db/demo/
//      after-seed.sql, never a migration), callable only with the service key. A live database has no such function.
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_URL } from "@/lib/supabase/config";

export const SANDBOX_DB_HOST = "db-sbx.campustwin.org";
export const IS_SANDBOX_BUILD = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";

export type DemoLogin = { role: string; label: string; email: string; host: string; path: string };

let marker: { at: number; ok: boolean } | null = null;

/** All three checks; the database answer is kept a minute per Worker copy. */
export async function sandboxReady(): Promise<boolean> {
  if (!IS_SANDBOX_BUILD) return false;
  if (new URL(SUPABASE_URL).hostname !== SANDBOX_DB_HOST) return false;
  if (marker && Date.now() - marker.at < 60_000) return marker.ok;
  let ok = false;
  try {
    const { data, error } = await createAdminClient().rpc("eternity_sandbox_marker" as never);
    ok = !error && typeof data === "string" && (data as string).startsWith("eternity-sandbox:");
  } catch { ok = false; }
  marker = { at: Date.now(), ok };
  return ok;
}

/** The one-click list (sandbox.demo_login in the demo database, filled by deploy/eternity-db/demo/demo-logins.sql). */
export async function demoLogins(): Promise<DemoLogin[]> {
  if (!(await sandboxReady())) return [];
  const { data, error } = await createAdminClient().rpc("eternity_sandbox_logins" as never);
  return error || !Array.isArray(data) ? [] : (data as DemoLogin[]);
}

/** The investor demo's switcher (sandbox.demo_switch, deploy/eternity-db/demo/demo-switch.sql): one row per edition, product
 *  and role. Kept a minute per Worker copy (it changes only when demo.sh runs). */
export type DemoEdition = "university" | "college" | "school";
export type DemoProduct = "campustwin" | "finance" | "hr" | "alumni" | "placement";
export type DemoSwitchRow = { edition: DemoEdition; product: DemoProduct; role: string; label: string; note: string; email: string; host: string; path: string; default: boolean };
let switchRows: { at: number; rows: DemoSwitchRow[] } | null = null;
export async function demoSwitchRows(): Promise<DemoSwitchRow[]> {
  if (!(await sandboxReady())) return [];
  if (switchRows && Date.now() - switchRows.at < 60_000) return switchRows.rows;
  const { data, error } = await createAdminClient().rpc("eternity_demo_switch" as never);
  const rows = error || !Array.isArray(data) ? [] : (data as DemoSwitchRow[]);
  if (!error) switchRows = { at: Date.now(), rows };
  return rows;
}
