import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Who has not paid" };
const PAGE = 100;

export default async function Defaulters({ searchParams }: { searchParams: Promise<{ asof?: string; days?: string; cls?: string; page?: string }> }) {
  const { db, org, caps } = await feeCtx("all");
  const sp = await searchParams;
  const today = todayIST();
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? "") ? sp.asof! : today;
  const days = Math.max(0, Number(sp.days) || 1);
  const cls = (sp.cls ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);
  const { data } = await loose(db).rpc("fee_defaulters", { p_org: org.id, p_as_of: asOf, p_min_days: days, p_class: cls || null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  const rows = (data ?? []) as { payer_id: number; admission_no: string; name: string; class_key: string | null; section: string | null; phone: string | null; overdue: number; not_yet_due: number; oldest_due: string; days_overdue: number;
    age_0_30: number; age_31_60: number; age_61_90: number; age_over_90: number; total_rows: number }[];
  const total = rows[0]?.total_rows ?? 0;
  const pages = Math.max(1, Math.ceil(Number(total) / PAGE));
  const qs = (p: number) => new URLSearchParams({ asof: asOf, days: String(days), ...(cls ? { cls } : {}), page: String(p) }).toString();
  return (
    <div>
      <PageHeader title="Who has not paid" sub={`Overdue on ${fmtDate(asOf)}: ${total} students`}>
        <Link href={`/fees/reminders?${new URLSearchParams({ asof: asOf, ...(cls ? { cls } : {}) })}`} className={btnGhost}>Print reminder letters</Link>
        <Link href={`/fees/defaulters/csv?${qs(1)}`} className={btnGhost}>Download CSV</Link>
      </PageHeader>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input type="date" name="asof" defaultValue={asOf} aria-label="As of" className={`${inputBase} w-auto`} />
        <input name="days" defaultValue={days} inputMode="numeric" aria-label="At least this many days late" className={`${inputBase} w-20`} />
        <span className="text-[13px] text-cx-muted">days late or more</span>
        <input name="cls" defaultValue={cls} placeholder="Class or course" className={`${inputBase} w-40`} />
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Class" }, { label: "Phone" }, { label: "Oldest due" }, { label: "0-30", right: true }, { label: "31-60", right: true }, { label: "61-90", right: true }, { label: "Over 90", right: true }, { label: "Late", right: true }]}>
            {rows.map((r) => (
              <tr key={r.payer_id}><td className={td}><Who id={r.payer_id} name={r.name} href={`/fees/payers/${r.payer_id}`} /></td><td className={tdHide}>{r.admission_no}</td><td className={td}>{r.class_key}{r.section ? ` ${r.section}` : ""}</td><td className={td}>{r.phone ? <a href={`tel:${r.phone}`} className={linkCls}>{r.phone}</a> : ""}</td>
                <td className={td}>{fmtDate(r.oldest_due)} ({r.days_overdue} d)</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.age_0_30, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.age_31_60, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.age_61_90, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.age_over_90, true)}</td>
                <td className={`${td} text-right font-medium tabular-nums`}>{amt(r.overdue)}{caps.collect && <Link href={`/fees/collect?payer=${r.payer_id}`} className={`${linkCls} block text-[12.5px]`}>Collect</Link>}</td></tr>
            ))}
          </Table>
        ) : <Empty>No one is overdue.</Empty>}
      </Section>
      {pages > 1 && (
        <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
          {page > 1 && <Link href={`/fees/defaulters?${qs(page - 1)}`} className={linkCls}>Previous</Link>}Page {page} of {pages}
          {page < pages && <Link href={`/fees/defaulters?${qs(page + 1)}`} className={linkCls}>Next</Link>}
        </p>
      )}
    </div>
  );
}
