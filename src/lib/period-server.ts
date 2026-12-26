import "server-only";
import { cookies } from "next/headers";
import { PERIODS, periodCookie, type Period, type PeriodKey } from "@/lib/periods";

const addDays = (iso: string, d: number) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const todayIST = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** The span a card shows: the person's last choice for that card (kept in a cookie), else the default. `from`/`to` are
 *  India dates; Yesterday is yesterday only, Today is today only, the others end today. */
export async function readPeriod(card: string, fallback: PeriodKey = "30"): Promise<Period & { from: string; to: string }> {
  const v = (await cookies()).get(periodCookie(card))?.value;
  const p = PERIODS.find((x) => x.key === v) ?? PERIODS.find((x) => x.key === fallback)!;
  const today = todayIST();
  if (p.key === "yesterday") { const y = addDays(today, -1); return { ...p, from: y, to: y }; }
  return { ...p, from: addDays(today, -(p.days - 1)), to: today };
}
