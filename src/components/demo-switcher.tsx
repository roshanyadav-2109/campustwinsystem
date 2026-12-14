import { connection } from "next/server";
import { IS_SANDBOX_BUILD, demoSwitchRows } from "@/lib/sandbox";
import { DemoSwitcherPanel } from "@/components/demo-switcher-panel";

// The investor demo's floating switcher (eternity-plans/investor-demo.md): only in a demo build, and only when the database
// says it is the demo (src/lib/sandbox.ts, all three checks). Live builds render nothing and never ask the database.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

export async function DemoSwitcher({ here = "campustwin" }: { here?: string }) {
  if (!IS_SANDBOX_BUILD) return null;
  await connection();
  const rows = await demoSwitchRows();
  if (!rows.length) {
    return <a href="/sandbox" className="fixed bottom-2 left-2 z-[9999] rounded bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-black shadow print:hidden">DEMO · test data · nothing is sent</a>;
  }
  const items = rows.map(({ edition, product, role, label, note }) => ({ edition, product, role, label, note }));
  return <DemoSwitcherPanel rows={items} switchUrl={`https://demo.${BASE}/demo-switch`} here={here} />;
}
