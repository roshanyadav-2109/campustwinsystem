// Read-only fee lists and the year overview, in the new visual language
// (docs/design/campustwin/visual-language.md). Buttons inside rows come from fees-office.
import Link from "@/components/ui/hover-link";
import { higherWords } from "@/i18n/translate";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import { ReceiptActions } from "@/components/fees/fees-office";
import { Empty, Fig, INK, Split, Track, Gauge } from "@/components/fees/ui";
import {
  KIND_LABEL, MODE_LABEL, fmtDay, fmtMoney,
  type FeeOverview, type InvoiceView, type PaymentView,
} from "@/components/fees/shared";

const R = "text-right tabular-nums";

// A bill's state as a word with a dot: green when paid, amber when it needs chasing, grey otherwise.
function BillStatus({ inv }: { inv: InvoiceView }) {
  if (inv.status === "paid") return <span className="ct-status ct-ok whitespace-nowrap">Paid</span>;
  if (inv.status === "cancelled") return <span className="ct-status whitespace-nowrap text-[var(--ct-faint)]">Cancelled</span>;
  if (inv.overdue) return <span className="ct-status ct-warn whitespace-nowrap">{inv.status === "part" ? "Part paid, late" : "Late"}</span>;
  if (inv.status === "part") return <span className="ct-status whitespace-nowrap text-[var(--ct-text-2)]">Part paid</span>;
  return <span className="ct-status whitespace-nowrap text-[var(--ct-muted)]">Due</span>;
}

// The year at a glance: what came in against what was billed, what is still out, and what is late.
export function OverviewView({ data, yearName, edition }: { data: FeeOverview; yearName: string; edition?: string }) {
  const modeTotal = data.byMode.reduce((n, m) => n + m.amount, 0);
  const collected = data.byClass.reduce((n, c) => n + c.collected, 0);
  const pct = data.billed > 0 ? Math.round((data.collected / data.billed) * 100) : 0;
  return (
    <div className="flex flex-col gap-4">
      <section className="ct-card flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
        <div className="min-w-0 flex-[1.4] px-5 py-4">
          <div className="ct-mlabel">Collected, {yearName}</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Fig value={data.collected} text={fmtMoney(data.collected)} size={32} kind="in" money="in" />
            {data.billed > 0 && <span className="inline-flex items-center gap-2"><Gauge pct={pct} size={40} label={`${pct}% of billed collected`} /><span className="ct-meta">{pct}% of {fmtMoney(data.billed)}</span></span>}
          </div>
          <Track done={data.collected} total={data.billed} className="mt-4" />
        </div>
        <div className="min-w-0 flex-1 px-5 py-4">
          <div className="ct-mlabel">Still to come</div>
          <div className="mt-2"><Fig value={data.pending} text={fmtMoney(data.pending)} size={24} kind="due" money="billed" /></div>
        </div>
        <div className="min-w-0 flex-1 px-5 py-4">
          <div className="ct-mlabel">Late bills</div>
          <div className="mt-2 flex items-baseline gap-2">
            <Fig value={data.overdueCount} text={data.overdueCount.toLocaleString("en-IN")} size={24} kind="bad" />
            {data.overdueCount > 0 && <span className="ct-needs">{fmtMoney(data.overdueAmount)}</span>}
          </div>
          {data.overdueCount > 0
            ? <Link href="/dashboard/fees?view=dues" className="ct-meta ct-link mt-3 inline-block">See who owes</Link>
            : <div className="ct-meta mt-3">None late</div>}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-12">
        <section className="ct-card px-5 pb-2 pt-5 lg:col-span-8">
          <h2 className="text-[14px] font-semibold">By class</h2>
          {data.byClass.length === 0 ? (
            <Empty title="No fees raised this year" next={<Link href="/dashboard/fees?view=raise" className="ct-link">Raise fees</Link>} />
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="ct-table min-w-[560px]">
                <thead><tr>
                  <th>Class</th><th className="w-[30%]">Collected</th><th className={R}>Billed</th><th className={R}>Collected</th><th className={R}>To come</th>
                </tr></thead>
                <tbody>
                  {data.byClass.map((c) => (
                    <tr key={c.classId ?? "other"}>
                      <td className="font-medium">{c.name}</td>
                      <td><Track done={c.collected} total={c.billed} /></td>
                      <td className={`${R} text-[var(--ct-text-2)]`}>{fmtMoney(c.billed)}</td>
                      <td className={R}>{fmtMoney(c.collected)}</td>
                      <td className={`${R} ${c.pending ? "" : "text-[var(--ct-faint)]"}`}>{fmtMoney(c.pending)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td>{higherWords("Whole school", edition)}</td><td />
                    <td className={R}>{fmtMoney(data.billed)}</td>
                    <td className={R}>{fmtMoney(collected)}</td>
                    <td className={R}>{fmtMoney(data.pending)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="ct-card self-start p-5 lg:col-span-4">
          <h2 className="text-[14px] font-semibold">How it was paid</h2>
          {data.byMode.length === 0 ? (
            <Empty title="No payments this year" next={<Link href="/dashboard/fees?view=collect" className="ct-link">Collect a fee</Link>} />
          ) : (
            <>
              <div className="mt-3"><Fig value={modeTotal} text={fmtMoney(modeTotal)} size={24} /></div>
              <div className="mt-4">
                <Split label="Payments by mode" parts={[...data.byMode].sort((a, b) => b.amount - a.amount).map((m, i) => ({
                  key: m.mode, label: MODE_LABEL[m.mode], value: m.amount, text: fmtMoney(m.amount), color: INK[Math.min(i, INK.length - 1)],
                }))} />
              </div>
              <ul className="mt-4 border-t border-[var(--ct-line)]">
                {data.byMode.map((m) => (
                  <li key={m.mode} className="flex items-center gap-2 border-b border-[var(--ct-line)] py-2 text-[13px] last:border-0">
                    <span className="flex-1">{MODE_LABEL[m.mode]}</span>
                    <span className="ct-meta">{m.count} {m.count === 1 ? "entry" : "entries"}</span>
                    <span className="w-28 text-right tabular-nums">{fmtMoney(m.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="ct-meta mt-2">Refunds come off the mode they went back by.</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

// One student's bills. `action` adds buttons at the end of a row (Collect, Pay online...).
export function InvoiceTable({ invoices, action, empty }: { invoices: InvoiceView[]; action?: (inv: InvoiceView) => React.ReactNode; empty?: React.ReactNode }) {
  if (!invoices.length) return <>{empty ?? <Empty title="No bills yet" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="ct-table min-w-[640px]">
        <thead><tr>
          <th>Bill</th><th>Due</th><th className={R}>Amount</th><th className={R}>Paid</th><th className={R}>Balance</th><th className="pl-2">Status</th>
          {action && <th><span className="sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>
          {invoices.map((inv) => (
            <tr key={inv.id} className={`align-top ${inv.status === "cancelled" ? "text-[var(--ct-faint)]" : ""}`}>
              <td className="py-2.5!">
                <div className="font-medium">{inv.title}</div>
                {inv.lines.length > 0 && (
                  <div className="mt-0.5 max-w-[360px] text-[12px] text-[var(--ct-muted)]">{inv.lines.map((l) => `${l.name} ${fmtMoney(l.amount)}`).join(" · ")}</div>
                )}
              </td>
              <td className="whitespace-nowrap py-2.5! tabular-nums text-[var(--ct-text-2)]">{fmtDay(inv.dueDate)}</td>
              <td className={`${R} py-2.5! text-[var(--ct-text-2)]`}>{fmtMoney(inv.amount)}</td>
              <td className={`${R} py-2.5! text-[var(--ct-text-2)]`}>{fmtMoney(inv.paid)}</td>
              <td className={`${R} py-2.5! font-semibold ${inv.balance ? "" : "font-normal! text-[var(--ct-faint)]"}`}>{fmtMoney(inv.balance)}</td>
              <td className="py-2.5! pl-2"><BillStatus inv={inv} /></td>
              {action && <td className="py-2! pr-0!"><span className="ct-row-actions block">{action(inv)}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Payments, each with its receipt. `showStudent` adds who paid (lists for the whole school).
export function PaymentTable({ payments, showStudent, studentHref, empty, manage }: {
  payments: PaymentView[]; showStudent?: boolean; studentHref?: (studentId: number) => string; empty: React.ReactNode; manage?: boolean;
}) {
  if (!payments.length) return <>{typeof empty === "string" ? (empty ? <Empty title={empty} /> : null) : empty}</>;
  // lines of one combined receipt (0801), so its download prints the whole payment
  const groups = new Map<number, PaymentView[]>();
  for (const p of payments) if (p.groupId && p.kind === "payment") groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);
  return (
    <div className="overflow-x-auto">
      <table className="ct-table min-w-[680px]">
        <thead><tr>
          <th>Receipt</th><th>Date</th>
          {showStudent && <th>Student</th>}
          <th>For</th><th>Mode</th><th className={R}>Amount</th>
          <th><span className="sr-only">Receipt and actions</span></th>
        </tr></thead>
        <tbody>
          {payments.map((p) => {
            const off = p.status !== "valid";
            return (
              <tr key={p.id} className="align-top">
                <td className="whitespace-nowrap py-2.5!">
                  <span className="ct-code text-[var(--ct-text)]!">{p.receiptNo}</span>
                  {p.groupNo && <div className="ct-meta">Part of <span className="ct-code">{p.groupNo}</span></div>}
                </td>
                <td className="whitespace-nowrap py-2.5! tabular-nums text-[var(--ct-text-2)]">{fmtDay(p.paidOn)}</td>
                {showStudent && (
                  <td className="py-2.5!">
                    {studentHref
                      ? <Link prefetch={false} href={studentHref(p.studentId)} className="font-medium hover:underline">{p.studentName}</Link>
                      : <span className="font-medium">{p.studentName}</span>}
                    <div className="ct-meta">{p.classLabel}{p.classLabel && p.admissionNo ? " · " : ""}<span className="ct-code">{p.admissionNo}</span></div>
                  </td>
                )}
                <td className="py-2.5!">
                  <span className={off ? "text-[var(--ct-muted)] line-through" : ""}>{p.invoiceTitle}</span>
                  <span className="ml-2 inline-flex flex-wrap gap-x-2">
                    {p.kind !== "payment" && <span className="ct-meta text-[var(--ct-text-2)]!">{KIND_LABEL[p.kind]}</span>}
                    {off && <span className="ct-status ct-warn text-[12px]!">{p.status === "bounced" ? "Bounced" : "Cancelled"}</span>}
                    {!off && p.chequeStatus === "received" && <span className="ct-meta">Not cleared yet</span>}
                    {p.chequeStatus === "cleared" && <span className="ct-status ct-ok text-[12px]!">Cleared</span>}
                  </span>
                  {p.reference && <div className="ct-meta">Ref. {p.reference}</div>}
                </td>
                <td className="py-2.5! text-[var(--ct-text-2)]">{MODE_LABEL[p.mode] ?? p.mode}</td>
                <td className={`${R} py-2.5! ${p.isRefund ? "text-[var(--ct-text-2)]" : "font-medium"}`}>{fmtMoney(p.isRefund ? -p.amount : p.amount)}</td>
                <td className="py-2! pr-0! text-right">
                  <span className="ct-row-actions inline-flex flex-col items-end gap-1">
                    <ReceiptButton receipt={toReceipt(p, p.groupId ? groups.get(p.groupId) : undefined)} />
                    {manage && <ReceiptActions payment={p} />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Only what the receipt needs crosses to the browser.
function toReceipt(p: PaymentView, group?: PaymentView[]) {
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
