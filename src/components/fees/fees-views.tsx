// Read-only fee lists and the year overview, in the new visual language
// (docs/design/campustwin/visual-language.md). Buttons inside rows come from fees-office.
import Link from "@/components/ui/hover-link";
import { higherWords } from "@/i18n/translate";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import { ReceiptActions } from "@/components/fees/fees-office";
import { CAT, Card, Chip, Columns, Donut, Empty, Gauge, Metric, RowBlock, Track, shade, Kv } from "@/ui/parts";
import {
  KIND_LABEL, MODE_LABEL, fmtDay, fmtMoney,
  type FeeMode, type FeeOverview, type InvoiceView, type PaymentView,
} from "@/components/fees/shared";

const R = "text-right tabular-nums";
// owner, 4 Dec: one hue per section. Money coming in is drawn in this one colour and its shades.
export const FEE_HUE = CAT[1];
// "₹2.3L", "₹12k": short money for chart axes and the middle of a donut.
export const shortMoney = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${+(a / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${sign}₹${+(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${sign}₹${+(a / 1e3).toFixed(1)}k`;
  return `${sign}₹${Math.round(a)}`;
};

// A bill's state as a chip: green when paid, burnt orange when late, grey otherwise.
function BillStatus({ inv }: { inv: InvoiceView }) {
  if (inv.status === "paid") return <Chip tone="ok">Paid</Chip>;
  if (inv.status === "cancelled") return <Chip>Cancelled</Chip>;
  if (inv.overdue) return <Chip tone="bad">{inv.status === "part" ? "Part paid, late" : "Late"}</Chip>;
  if (inv.status === "part") return <Chip>Part paid</Chip>;
  return <Chip>Due</Chip>;
}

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

// The year at a glance: what came in against what was billed, the last 30 days, how it was paid, and each class.
export function OverviewView({ data, yearName, edition, days }: { data: FeeOverview; yearName: string; edition?: string; days: { day: string; amount: number }[] }) {
  const modeTotal = data.byMode.reduce((n, m) => n + m.amount, 0);
  const collected = data.byClass.reduce((n, c) => n + c.collected, 0);
  const pct = data.billed > 0 ? Math.round((data.collected / data.billed) * 100) : 0;
  return (
    <div className="flex flex-col gap-4">
      <Card title={yearName}>
        <div className="ct-metrics is-even gap-y-4">
          <Metric label="Collected" value={fmtMoney(data.collected)} zero={!data.collected} kind="in" size={32}
            mark={data.billed > 0 ? <Gauge pct={pct} size={44} label={`${pct}% of billed collected`} /> : undefined}
            note={data.billed > 0 ? `${pct}% of ${fmtMoney(data.billed)}` : undefined} />
          <Metric label="Still to come" value={fmtMoney(data.pending)} zero={!data.pending} kind="due" />
          <Metric label="Late bills" value={data.overdueCount.toLocaleString("en-IN")} zero={!data.overdueCount} kind="bad"
            href={data.overdueCount > 0 ? "/dashboard/fees?view=dues" : undefined} note={data.overdueCount > 0 ? fmtMoney(data.overdueAmount) : undefined} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="flex lg:col-span-8">
          <Card title="Last 30 days" href="/dashboard/fees?view=dayend" className="w-full">
            <CollectionColumns days={days} />
          </Card>
        </div>
        <div className="flex lg:col-span-4">
          <Card title="How it was paid" className="w-full">
            <ModeDonut label="Payments by mode this year" modes={data.byMode} center={modeTotal > 0 ? { value: shortMoney(modeTotal), label: "in all" } : undefined} />
          </Card>
        </div>
      </div>

      <Card title="By class">
        {data.byClass.length === 0 ? (
          <Empty icon="fees" title="No fees raised yet" action={<Link href="/dashboard/fees?view=raise" className="ct-btn">Raise fees</Link>} />
        ) : (
          <div className="overflow-x-auto">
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
                    <td className={`${R} ${c.pending ? "" : "text-[var(--ct-muted)]"}`}>{fmtMoney(c.pending)}</td>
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
      </Card>
    </div>
  );
}

// Receipts as row blocks (today's counter): who paid, the receipt number in grey, the amount and mode, Print.
export function ReceiptRows({ payments, studentHref, empty = "No fees yet" }: { payments: PaymentView[]; studentHref?: (studentId: number) => string; empty?: string }) {
  if (!payments.length) return <p className="ct-meta py-6 text-center">{empty}</p>;
  const groups = new Map<number, PaymentView[]>();
  for (const p of payments) if (p.groupId && p.kind === "payment") groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);
  return (
    <div>
      {[...payments].reverse().map((p) => {
        const off = p.status !== "valid";
        return (
          <RowBlock key={p.id} name={p.studentName} faceSize={32} href={studentHref?.(p.studentId)}
            code={<Kv k="Receipt" v={p.receiptNo} />}
            chips={<>
              {p.kind !== "payment" && <Chip>{KIND_LABEL[p.kind]}</Chip>}
              {off && <Chip tone="bad">{p.status === "bounced" ? "Bounced" : "Cancelled"}</Chip>}
            </>}
            aside={(
              <span className="flex flex-col items-end">
                <span className={off ? "text-[var(--ct-muted)] line-through" : p.isRefund ? "text-[var(--ct-text-2)]" : ""}>{fmtMoney(p.isRefund ? -p.amount : p.amount)}</span>
                <span className="ct-meta font-normal">{MODE_LABEL[p.mode] ?? p.mode}</span>
              </span>
            )}
            actions={<ReceiptButton receipt={toReceipt(p, p.groupId ? groups.get(p.groupId) : undefined)} />} />
        );
      })}
    </div>
  );
}

// One student's bills. `action` adds buttons at the end of a row (Collect, Pay online...).
export function InvoiceTable({ invoices, action, empty }: { invoices: InvoiceView[]; action?: (inv: InvoiceView) => React.ReactNode; empty?: React.ReactNode }) {
  if (!invoices.length) return <>{empty ?? <Empty icon="fees" title="No bills yet" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="ct-table min-w-[640px]">
        <thead><tr>
          <th>Bill</th><th>Due by</th><th className={R}>Amount</th><th className={R}>Paid</th><th className={R}>Due</th><th className="pl-2">Status</th>
          {action && <th><span className="sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>
          {invoices.map((inv) => (
            <tr key={inv.id} className={`align-top ${inv.status === "cancelled" ? "text-[var(--ct-muted)]" : ""}`}>
              <td className="py-2.5!">
                <div className="font-medium">{inv.title}</div>
                {inv.lines.length > 0 && (
                  <div className="mt-0.5 max-w-[360px] text-[12px] text-[var(--ct-muted)]">{inv.lines.map((l) => `${l.name} ${fmtMoney(l.amount)}`).join(" ")}</div>
                )}
              </td>
              <td className="whitespace-nowrap py-2.5! tabular-nums text-[var(--ct-text-2)]">{fmtDay(inv.dueDate)}</td>
              <td className={`${R} py-2.5! text-[var(--ct-text-2)]`}>{fmtMoney(inv.amount)}</td>
              <td className={`${R} py-2.5! text-[var(--ct-text-2)]`}>{fmtMoney(inv.paid)}</td>
              <td className={`${R} py-2.5! font-semibold ${inv.balance ? "" : "font-normal! text-[var(--ct-muted)]"}`}>{fmtMoney(inv.balance)}</td>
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
  if (!payments.length) return <>{typeof empty === "string" ? (empty ? <Empty icon="fees" title={empty} /> : null) : empty}</>;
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
                    <div className="ct-meta">{p.classLabel}{p.classLabel && p.admissionNo ? " " : ""}<span className="ct-code">{p.admissionNo}</span></div>
                  </td>
                )}
                <td className="py-2.5!">
                  <span className={off ? "text-[var(--ct-muted)] line-through" : ""}>{p.invoiceTitle}</span>
                  <span className="ml-2 inline-flex flex-wrap gap-x-2">
                    {p.kind !== "payment" && <Chip>{KIND_LABEL[p.kind]}</Chip>}
                    {off && <Chip tone="bad">{p.status === "bounced" ? "Bounced" : "Cancelled"}</Chip>}
                    {!off && p.chequeStatus === "received" && <span className="ct-meta">Not cleared yet</span>}
                    {p.chequeStatus === "cleared" && <Chip tone="ok">Cleared</Chip>}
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
