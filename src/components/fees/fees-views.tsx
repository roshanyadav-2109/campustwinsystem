// The fee figures and graphs: the year, a day by mode. The lists (bills, receipts, dues) are in fees-lists.
import Link from "@/components/ui/hover-link";
import { higherWords } from "@/i18n/translate";
import { None } from "@/components/student/record-list";
import { CAT, Card, Columns, Donut, shade } from "@/ui/parts";
import { Bar, Insight, InsightRow } from "@/ui/kit";
import {
  MODE_LABEL, fmtMoney,
  type FeeMode, type FeeOverview, type PaymentView,
} from "@/components/fees/shared";

const R = "text-right tabular-nums";
// owner, 4 Dec: one hue per section. Money coming in is drawn in this one colour and its shades.
const FEE_HUE = CAT[1];
// "₹2.3L", "₹12k": short money for chart axes and the middle of a donut.
export const shortMoney = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${+(a / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${sign}₹${+(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${sign}₹${+(a / 1e3).toFixed(1)}k`;
  return `${sign}₹${Math.round(a)}`;
};

// Money by mode as a donut in one hue: the three biggest modes, the rest together as "Other".
export function ModeDonut({ modes, label, center, size = 136 }: { modes: { mode: FeeMode | string; amount: number }[]; label: string; center?: { value: string; label?: string }; size?: number }) {
  const sorted = [...modes].filter((m) => m.amount > 0).sort((a, b) => b.amount - a.amount);
  const top = sorted.slice(0, 3);
  const rest = sorted.slice(3).reduce((n, m) => n + m.amount, 0);
  const parts = [
    ...top.map((m, i) => ({ key: String(m.mode), label: MODE_LABEL[m.mode as FeeMode] ?? String(m.mode), value: m.amount, text: fmtMoney(m.amount), color: shade(FEE_HUE, i) })),
    ...(rest > 0 ? [{ key: "other", label: "Other", value: rest, text: fmtMoney(rest), color: shade(FEE_HUE, 3) }] : []),
  ];
  return <Donut label={label} parts={parts} center={center} size={size} empty="No fees yet" />;
}

// Fees collected each day as columns (net of refunds). `days` oldest first.
export function CollectionColumns({ days, height = 150 }: { days: { day: string; amount: number }[]; height?: number }) {
  const label = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  return (
    <Columns label="Fees collected each day" format={shortMoney} height={height} color={FEE_HUE} empty="No fees yet"
      items={days.map((d) => ({ key: d.day, label: String(Number(d.day.slice(8, 10))), value: Math.max(0, d.amount), tip: `${label(d.day)} ${fmtMoney(d.amount)}` }))} />
  );
}

/** One figure's graph: how much of the whole it is. */
const part = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

// The year: what came in, what is still to come and what is late, the last 30 days, how it was paid, and each class.
export function OverviewView({ data, yearName, edition, days, office }: { data: FeeOverview; yearName: string; edition?: string; days: { day: string; amount: number }[]; /** opens Day end and Raise fees */ office: boolean }) {
  const modeTotal = data.byMode.reduce((n, m) => n + m.amount, 0);
  const collected = data.byClass.reduce((n, c) => n + c.collected, 0);
  const pct = part(data.collected, data.billed), left = part(data.pending, data.billed), late = part(data.overdueAmount, data.billed);
  return (
    <>
      <InsightRow>
        <Insight title={`Collected in ${yearName}`} figure={fmtMoney(data.collected)} word={data.billed > 0 ? `${pct}% of ${fmtMoney(data.billed)}` : undefined}>
          {data.billed > 0 && <Bar pct={pct} label={`${pct}% of what was billed is collected`} />}
        </Insight>
        <Insight title="Still to come" figure={fmtMoney(data.pending)} word={data.billed > 0 ? `${left}% of what was billed` : undefined}>
          {data.billed > 0 && <Bar pct={left} label={`${left}% of what was billed is still to come`} />}
        </Insight>
        <Insight title="Late bills" href={data.overdueCount > 0 ? "/dashboard/fees?view=dues" : undefined} figure={data.overdueCount.toLocaleString("en-IN")} bad={data.overdueCount > 0} word={data.overdueCount > 0 ? fmtMoney(data.overdueAmount) : undefined}>
          {data.billed > 0 && <Bar pct={late} bad={data.overdueCount > 0} label={`${late}% of what was billed is late`} />}
        </Insight>
      </InsightRow>

      <div className="mb-9 grid gap-4 lg:grid-cols-12">
        <Card title="Last 30 days" href={office ? "/dashboard/fees?view=dayend" : undefined} className="min-w-0 lg:col-span-8"><CollectionColumns days={days} /></Card>
        <Card title="How it was paid" className="min-w-0 lg:col-span-4">
          <ModeDonut label="Payments by mode this year" modes={data.byMode} center={modeTotal > 0 ? { value: shortMoney(modeTotal), label: "in all" } : undefined} />
        </Card>
      </div>

      <section aria-label="By class" className="mb-9">
        <h2 className="t-h2 mb-3 text-ink-900">By class</h2>
        {data.byClass.length === 0 ? (
          <None>No fees raised yet.{office && <> <Link href="/dashboard/fees?view=raise" className="underline underline-offset-[3px]">Raise fees</Link></>}</None>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead><tr><th scope="col" className="text-left">Class</th><th scope="col" className="w-[30%] text-left">Paid so far</th><th scope="col" className={R}>Billed</th><th scope="col" className={R}>Collected</th><th scope="col" className={R}>To come</th></tr></thead>
              <tbody>
                {data.byClass.map((c) => (
                  <tr key={c.classId ?? "other"}>
                    <th scope="row">{c.name}</th>
                    <td><span className="flex items-center gap-3"><span className="flex min-w-0 flex-1"><Bar pct={part(c.collected, c.billed)} label={`${part(c.collected, c.billed)}% collected`} /></span><span className="w-10 shrink-0 text-right tabular-nums">{part(c.collected, c.billed)}%</span></span></td>
                    <td className={R}>{fmtMoney(c.billed)}</td><td className={R}>{fmtMoney(c.collected)}</td><td className={R}>{fmtMoney(c.pending)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row" className="text-left">{higherWords("Whole school", edition)}</th><td /><td className={R}>{fmtMoney(data.billed)}</td><td className={R}>{fmtMoney(collected)}</td><td className={R}>{fmtMoney(data.pending)}</td></tr></tfoot>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

// What came in on a day, by the way it was paid, with the day's total.
export function ModeTable({ modes }: { modes: { mode: FeeMode | string; n: number; inAmt: number; outAmt: number }[] }) {
  const sum = (f: (m: (typeof modes)[number]) => number) => modes.reduce((a, m) => a + f(m), 0);
  return (
    <section aria-label="By mode" className="mb-9">
      <h2 className="t-h2 mb-3 text-ink-900">By mode</h2>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr><th scope="col" className="text-left">Mode</th><th scope="col" className={R}>Receipts</th><th scope="col" className={R}>Received</th><th scope="col" className={R}>Refunded</th><th scope="col" className={R}>Net</th></tr></thead>
          <tbody>
            {modes.map((m) => (
              <tr key={m.mode}><th scope="row">{MODE_LABEL[m.mode as FeeMode] ?? m.mode}</th><td className={R}>{m.n}</td><td className={R}>{fmtMoney(m.inAmt)}</td><td className={R}>{m.outAmt ? fmtMoney(m.outAmt) : ""}</td><td className={R}>{fmtMoney(m.inAmt - m.outAmt)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row" className="text-left">Total</th><td className={R}>{sum((m) => m.n)}</td><td className={R}>{fmtMoney(sum((m) => m.inAmt))}</td><td className={R}>{sum((m) => m.outAmt) ? fmtMoney(sum((m) => m.outAmt)) : ""}</td><td className={R}>{fmtMoney(sum((m) => m.inAmt - m.outAmt))}</td></tr></tfoot>
        </table>
      </div>
    </section>
  );
}

// Only what the receipt needs crosses to the browser.
export function toReceipt(p: PaymentView, group?: PaymentView[]) {
  return {
    receiptNo: p.receiptNo, paidOn: p.paidOn, studentName: p.studentName, admissionNo: p.admissionNo, classLabel: p.classLabel,
    invoiceTitle: p.invoiceTitle, invoiceAmount: p.invoiceAmount, lines: p.lines, amount: p.amount, mode: p.mode,
    reference: p.reference, note: p.note, isRefund: p.isRefund,
    combined: p.groupNo && group && group.length ? {
      receiptNo: p.groupNo,
      bills: [...group].sort((a, b) => a.id - b.id).map((g) => ({ receiptNo: g.receiptNo, title: g.invoiceTitle, amount: g.amount, status: g.status })),
    } : null,
  };
}
