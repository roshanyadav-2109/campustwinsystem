import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayView, canManagePay, monthLabel } from "@/lib/payroll";
import { todayIST } from "@/lib/format";
import { PageHeader, Empty, btnPrimary } from "@/components/ui";
import { Icon } from "@/components/icons";
import { WorkSheet } from "@/components/payroll/work-sheet";
import { onPhone } from "@/phone/on-phone";
import { PhoneWork } from "@/phone/work-month";
import type { WorkRow } from "@/lib/work-pay";

export const metadata = { title: "This month's pay" };
export const dynamic = "force-dynamic";

const shift = (m: string, n: number) => { const d = new Date(m + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

// Everyone paid by the day, hour or class, or whose pay changes: one sheet a month (1182).
export default async function Work({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const ctx = await requirePayView();
  const manage = canManagePay(ctx), today = todayIST(), now = today.slice(0, 7) + "-01", { m } = await searchParams;
  // in the first days of a month the salary being prepared is last month's
  const start = Number(today.slice(8)) <= 10 ? shift(now, -1) : now;
  const month = m && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) && `${m}-01` <= now ? `${m}-01` : start;
  const { data, error } = await loose(ctx.db).rpc("work_month", { p_org: ctx.org.id, p_month: month });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as WorkRow[], phone = await onPhone();
  const arrow = "flex h-9 w-9 items-center justify-center rounded-md hover:bg-cx-hover";
  return (
    <div>
      <PageHeader title="This month's pay">
        <nav aria-label="Month" className="edge flex items-center rounded-md bg-white text-[14px] font-medium">
          <Link href={`/payroll/work?m=${shift(month, -1).slice(0, 7)}`} aria-label="Month before" className={arrow}><Icon name="chevron-left" size={16} /></Link>
          <span className="min-w-32 text-center">{monthLabel(month)}</span>
          {month < now ? <Link href={`/payroll/work?m=${shift(month, 1).slice(0, 7)}`} aria-label="Month after" className={arrow}><Icon name="chevron-right" size={16} /></Link> : <span className="w-9" />}
        </nav>
      </PageHeader>
      {!rows.length ? <div className="edge rounded-xl bg-white"><Empty pic="money" action={manage && <Link href="/payroll/pay" className={btnPrimary}>Staff salaries</Link>}>Nobody is paid by the day, hour or class yet</Empty></div>
        : phone ? <PhoneWork key={month} month={month} rows={rows} manage={manage} /> : <WorkSheet key={month} month={month} rows={rows} manage={manage} />}
    </div>
  );
}
