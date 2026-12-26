"use client";
// The office's fee lists: one table each, and a row's details with its steps in the side panel.
import { useRouter } from "next/navigation";
import { Face, Btn, FilterDate } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import { InvoiceActions, ReceiptActions } from "@/components/fees/fees-office";
import { toReceipt } from "@/components/fees/fees-views";
import { KIND_LABEL, MODE_LABEL, fmtDay, fmtMoney, type DueRow, type InvoiceView, type PaymentView, type StudentBrief } from "@/components/fees/shared";

const counter = (studentId: number) => `/dashboard/fees?view=collect&student=${studentId}`;
const daysLate = (n: number) => `${n} ${n === 1 ? "day" : "days"} late`;
const Late = ({ children }: { children: React.ReactNode }) => <span className="kc-word whitespace-nowrap"><Icon name="warning-circle" size={18} />{children}</span>;
const Fine = ({ children }: { children: React.ReactNode }) => <span className="kc-word whitespace-nowrap"><Sign kind="ok" size={18} />{children}</span>;

// ---------------------------------------------------------------------------
// Dues: who owes, how much and for how long; the bills in the side panel
// ---------------------------------------------------------------------------
export function DuesList({ rows, none, office }: { rows: DueRow[]; none: string; /** may collect */ office: boolean }) {
  const phone = (r: DueRow) => r.parentPhone && <a href={`tel:${r.parentPhone.replace(/[^\d+]/g, "")}`} className="whitespace-nowrap underline underline-offset-[3px]">{r.parentPhone}</a>;
  const anyPhone = rows.some((r) => r.parentPhone);
  return (
    <Records label="Students with dues" none={none}
      columns={[{ label: "Student", width: "22%" }, { label: "Class" }, { label: "Admission number", wide: true }, ...(anyPhone ? [{ label: "Parent's phone", wide: true }] : []),
        { label: "Bills", align: "right" as const }, { label: "Late" }, { label: "Due", align: "right" as const }, ...(office ? [{ label: "Payment", wide: true, width: "120px" }] : [])]}
      rows={rows.map((r) => ({
        id: r.studentId, name: r.name,
        cells: [<span key="n" className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</span>, r.classLabel, r.admissionNo, ...(anyPhone ? [phone(r)] : []), r.invoices, r.overdue ? <Late key="l">{daysLate(r.daysOverdue)}</Late> : "Not late yet", <b key="d" className="font-semibold">{fmtMoney(r.pending)}</b>,
          ...(office ? [<Btn key="c" size={28} href={counter(r.studentId)} aria-label={`Collect from ${r.name}`}>Collect</Btn>] : [])],
        body: (
          <>
            <Facts facts={[["Class", r.classLabel], ["Admission number", r.admissionNo], ["Parent's phone", phone(r)], ["Due", fmtMoney(r.pending)], ["Oldest bill due", fmtDay(r.oldestDue)], ["Late", r.overdue ? daysLate(r.daysOverdue) : null]]} />
            <table className="kc-table w-full">
              <thead><tr><th scope="col">Bill</th><th scope="col">Due by</th><th scope="col" className="text-right">Due</th></tr></thead>
              <tbody>{r.items.map((i, n) => <tr key={n}><th scope="row">{i.title}</th><td className="whitespace-nowrap tabular-nums">{fmtDay(i.dueDate)}</td><td className="text-right tabular-nums">{fmtMoney(i.balance)}</td></tr>)}</tbody>
            </table>
          </>
        ),
        foot: office ? <Btn kind="primary" href={counter(r.studentId)}>Collect</Btn> : undefined,
      }))} />
  );
}

// ---------------------------------------------------------------------------
// One student's bills
// ---------------------------------------------------------------------------
const billState = (i: InvoiceView) => (i.status === "paid" ? <Fine>Paid</Fine> : i.status === "cancelled" ? "Cancelled"
  : i.overdue ? <Late>{i.status === "part" ? "Part paid, late" : "Late"}</Late> : i.status === "part" ? "Part paid" : "Due");

export function BillsList({ invoices, student, loans, right }: { invoices: InvoiceView[]; student: StudentBrief; loans: boolean; right?: React.ReactNode }) {
  return (
    <Records art="no-bills" label="Bills" title="Bills" right={right} none="No bills yet"
      columns={[{ label: "Bill", width: "26%" }, { label: "Due by" }, { label: "Amount", align: "right" }, { label: "Paid", align: "right" }, { label: "Due", align: "right" }, { label: "Status" }]}
      rows={invoices.map((i) => ({
        id: i.id, name: i.title,
        cells: [i.title, fmtDay(i.dueDate), fmtMoney(i.amount), fmtMoney(i.paid), <b key="d" className="font-semibold">{fmtMoney(i.balance)}</b>, <span key="s">{billState(i)}</span>],
        body: (
          <>
            <Facts facts={[["Status", billState(i)], ["Due by", fmtDay(i.dueDate)], ["Amount", fmtMoney(i.amount)], ["Paid", fmtMoney(i.paid)], ["Due", <b key="d">{fmtMoney(i.balance)}</b>]]} />
            {i.lines.length > 0 && (
              <table className="kc-table w-full">
                <thead><tr><th scope="col">What it is for</th><th scope="col" className="text-right">Amount</th></tr></thead>
                <tbody>{i.lines.map((l, n) => <tr key={n}><th scope="row">{l.name}</th><td className="text-right tabular-nums">{fmtMoney(l.amount)}</td></tr>)}</tbody>
              </table>
            )}
            <InvoiceActions invoice={i} loans={loans} student={student} />
          </>
        ),
      }))} />
  );
}

// ---------------------------------------------------------------------------
// Receipts: for the whole institution, or one student's payments (manage: cheque cleared or bounced, cancel)
// ---------------------------------------------------------------------------
const payState = (p: PaymentView) => (p.status !== "valid" ? <Late>{p.status === "bounced" ? "Bounced" : "Cancelled"}</Late>
  : p.kind !== "payment" ? KIND_LABEL[p.kind] : p.chequeStatus === "cleared" ? <Fine>Cleared</Fine> : p.chequeStatus === "received" ? "Not cleared yet" : null);
const signed = (p: PaymentView) => fmtMoney(p.isRefund ? -p.amount : p.amount);

export function ReceiptsList({ payments, title, right, none, showStudent, openStudent, manage, search, newestLast }: {
  payments: PaymentView[]; title?: string; right?: React.ReactNode; none: React.ReactNode; showStudent?: boolean; /** a way to the student's fees */ openStudent?: boolean;
  manage?: boolean; search?: boolean; /** the list comes oldest first */ newestLast?: boolean;
}) {
  // lines of one combined receipt (0801), so its download prints the whole payment
  const groups = new Map<number, PaymentView[]>();
  for (const p of payments) if (p.groupId && p.kind === "payment") groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);
  const modes = [...new Set(payments.map((p) => p.mode))];
  const states = payments.some((p) => payState(p));
  return (
    <Records label={title ?? "Receipts"} title={title} right={right} none={none} search={search && payments.length > 10 ? "Name or receipt number" : undefined}
      filters={search && modes.length > 1 ? [{ key: "mode", label: "Paid by", options: [{ value: "", label: "All" }, ...modes.map((m) => ({ value: m, label: MODE_LABEL[m] ?? m }))] }] : []}
      columns={[...(showStudent ? [{ label: "Student", width: "20%" }] : []), { label: "Receipt" }, { label: "For", width: "20%", wide: true }, ...(showStudent ? [{ label: "Class", wide: true }] : []), { label: "Paid by" }, { label: "Date" },
        ...(states ? [{ label: "Status" }] : []), { label: "Amount", align: "right" as const }]}
      rows={(newestLast ? [...payments].reverse() : payments).map((p) => {
        const off = p.status !== "valid";
        return {
          id: p.id, name: showStudent ? p.studentName : `Receipt ${p.receiptNo}`, tags: { mode: p.mode }, find: `${p.receiptNo} ${p.groupNo ?? ""} ${p.admissionNo} ${p.invoiceTitle}`,
          cells: [...(showStudent ? [<span key="n" className="flex items-center gap-3"><Face name={p.studentName} photo={p.photo} gender={p.gender} size={28} />{p.studentName}</span>] : []), <span key="r" className="whitespace-nowrap">{p.receiptNo}</span>, p.invoiceTitle, ...(showStudent ? [p.classLabel] : []), MODE_LABEL[p.mode] ?? p.mode, fmtDay(p.paidOn),
            ...(states ? [<span key="s">{payState(p)}</span>] : []), <span key="a" className={off ? "line-through" : "font-semibold"}>{signed(p)}</span>],
          body: (
            <>
              <Facts facts={[["Receipt", p.receiptNo], ["Part of", p.groupNo], ["Student", showStudent ? p.studentName : null], ["Class", showStudent ? p.classLabel : null], ["Admission number", showStudent ? p.admissionNo : null],
                ["For", p.invoiceTitle], ["Amount", <span key="a" className={off ? "line-through" : "font-semibold"}>{signed(p)}</span>], ["Paid by", MODE_LABEL[p.mode] ?? p.mode], ["Reference", p.reference], ["Date", fmtDay(p.paidOn)], ["Status", payState(p)], ["Note", p.note]]} />
              <div className="flex flex-wrap items-start gap-2">
                <ReceiptButton receipt={toReceipt(p, p.groupId ? groups.get(p.groupId) : undefined)} big />
                {openStudent && <Btn href={counter(p.studentId)}>Open the student&apos;s fees</Btn>}
              </div>
              {manage && <ReceiptActions payment={p} />}
            </>
          ),
        };
      })} />
  );
}

/** The day whose counter is shown. */
export function DayFilter({ day, today }: { day: string; today: string }) {
  const router = useRouter();
  return <FilterDate label="Day" value={day} max={today} onChange={(d) => { if (d) router.push(`/dashboard/fees?view=dayend&day=${d}`); }} />;
}
