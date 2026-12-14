import { connection } from "next/server";
import { DemoSwitcherPanel, type SwitchItem } from "@/components/demo-switcher-panel";

// The investor demo's floating switcher (eternity-plans/investor-demo.md; the same file in every product of the demo).
// DEMO BUILDS ONLY, and only when all three checks pass, as CampusTwin's src/lib/sandbox.ts: the build flag, the demo's own
// database address, and the database's own answer (public.eternity_sandbox_marker(), which exists only in the demo database,
// service key only). Live builds never render it: the flag is inlined at build.
const IS_SANDBOX_BUILD = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";
const SANDBOX_DB_HOST = "db-sbx.campustwin.org";
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

let kept: { at: number; rows: SwitchItem[] } | null = null;

async function rpc(name: string): Promise<unknown> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "public" },
    body: "{}",
  });
  return r.ok ? r.json() : null;
}

async function demoRows(): Promise<SwitchItem[]> {
  try {
    if (new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname !== SANDBOX_DB_HOST) return [];
  } catch { return []; }
  if (kept && Date.now() - kept.at < 60_000) return kept.rows;
  try {
    const marker = await rpc("eternity_sandbox_marker");
    if (typeof marker !== "string" || !marker.startsWith("eternity-sandbox:")) return [];
    const data = await rpc("eternity_demo_switch");
    const rows = (Array.isArray(data) ? data : []).map((x: SwitchItem) => ({ edition: x.edition, product: x.product, role: x.role, label: x.label, note: x.note }));
    kept = { at: Date.now(), rows };
    return rows;
  } catch { return []; }
}

export async function DemoSwitcher({ here }: { here: string }) {
  if (!IS_SANDBOX_BUILD) return null;
  await connection();
  const rows = await demoRows();
  if (!rows.length) {
    return (
      <a href={`https://console${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/sandbox`}
        className="fixed bottom-2 left-2 z-[9999] rounded bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-black shadow print:hidden">DEMO · test data · nothing is sent</a>
    );
  }
  return <DemoSwitcherPanel rows={rows} switchUrl={`https://demo.${BASE}/demo-switch`} here={here} />;
}
