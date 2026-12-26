import { cookies } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { VIEW_COOKIE, readView } from "@/lib/money-view";
import { ViewPanel, type Rate } from "@/components/view-panel";

export const metadata = { title: "Currency and number format" };

// How this browser shows amounts on Home (owner, 25 Dec 2026): the institution's own exchange rates; the books never change.
export default async function CurrencyAndFormat() {
  const ctx = await getCtx();
  const [{ data }, jar] = await Promise.all([
    loose(ctx.db).from("fx_rate").select("currency, on_date, rate").eq("org_id", ctx.org.id).order("on_date", { ascending: false }).limit(300),
    cookies(),
  ]);
  const rates: Rate[] = [];
  for (const r of (data ?? []) as { currency: string; on_date: string; rate: number }[]) if (!rates.some((x) => x.currency === r.currency)) rates.push({ currency: r.currency, rate: Number(r.rate), on: fmtDate(r.on_date) });
  const want = readView(jar.get(VIEW_COOKIE)?.value);
  const view = want.cur === "INR" || rates.some((r) => r.currency === want.cur) ? want : { ...want, cur: "INR" };
  return (
    <div>
      <h1 className="sr-only">Currency and number format</h1>
      <p className="mb-4 text-[13.5px] text-cx-muted">For the amounts on Home, on this computer only. The books stay in rupees.</p>
      <ViewPanel view={view} rates={rates} canChange={ctx.setUp && ctx.books} />
    </div>
  );
}
