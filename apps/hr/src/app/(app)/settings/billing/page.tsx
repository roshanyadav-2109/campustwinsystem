import Link from "next/link";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { razorpayOn } from "@/lib/razorpay";
import { rupees } from "@/lib/states";
import { fmtDate } from "@/lib/format";
import { Section, Kpi, kpiStrip, Table, td, Empty, Status, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { choosePlan } from "../actions";
import { PayButton } from "./pay-button";

export const metadata = { title: "Plan and bills" };

type Plan = { code: string; name: string; price_paise: number; features: { free_employees?: number; modules?: string[] } };
type Inv = { id: number; number: string; period_start: string; period_end: string; quantity: number; free_employees: number; unit_paise: number; amount_paise: number; status: string; due_on: string; paid_at: string | null };
type Ev = { id: number; at: string; kind: string; detail: Record<string, unknown>; amount_paise: number | null; actor_label: string | null };

const MODULE = { people: "People records", attendance: "Attendance", leave: "Leave", payroll: "Payroll", statutory: "PF, ESI, tax and other statutory files", recruitment: "Recruitment", appraisal: "Appraisal" } as Record<string, string>;
const EVENT = { trial_started: "Trial started", trial_extended: "Trial extended", trial_ended: "Trial ended", plan_changed: "Plan changed", invoice_raised: "Invoice raised", invoice_void: "Invoice cancelled", payment_recorded: "Payment recorded", suspended: "Account suspended", reactivated: "Account reactivated" } as Record<string, string>;

export default async function Billing() {
  const ctx = await requireOwnerOrHead();
  const db = loose(ctx.db);
  const online = razorpayOn();
  const [{ data: st }, plans, invoices, events] = await Promise.all([
    db.rpc("billing_state", { p_org: ctx.org.id }),
    serviceClient("core").from("plan").select("code, name, price_paise, features").eq("product_code", "hr").eq("active", true).order("price_paise"),
    db.from("invoice").select("id, number, period_start, period_end, quantity, free_employees, unit_paise, amount_paise, status, due_on, paid_at").eq("org_id", ctx.org.id).order("period_start", { ascending: false }).limit(24),
    db.from("billing_event").select("id, at, kind, detail, amount_paise, actor_label").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(15),
  ]);
  const s = st ?? {};
  const planList = (plans.data ?? []) as Plan[];
  const inv = (invoices.data ?? []) as Inv[];
  const ev = (events.data ?? []) as Ev[];
  const status = s.status === "trial" ? (s.trial_days_left > 0 ? `Free trial, ${s.trial_days_left} ${s.trial_days_left === 1 ? "day" : "days"} left` : "Trial ended") : s.status === "active" ? "Active" : s.status === "past_due" ? "Payment overdue" : s.status === "paused" ? "Suspended" : "";
  const free = Number(s.free_employees ?? 10);
  const open = inv.filter((i) => i.status === "open");

  return (
    <div className="space-y-4">
      {!s.writable && (
        <p role="status" className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-3 text-[13.5px] text-cx-text-2">
          <b className="font-semibold text-cx-text">Your account is read-only.</b> Everything can still be read and nothing has been deleted. {open.length ? "Pay the open invoice below and it opens again." : "Choose a plan below; we will send the first invoice."}
        </p>
      )}
      <div className={kpiStrip}>
        <Kpi label="Plan" value={s.plan_name ?? "None"} sub={status} />
        <Kpi label="Employees on the 1st" value={s.employees_first_of_month ?? 0} sub={`${s.employees_now ?? 0} today`} />
        <Kpi label="Free employees" value={free} sub="never billed" />
        <Kpi label="This month's estimate" value={rupees(s.estimate_paise)} sub={`${Math.max(0, (s.employees_first_of_month ?? 0) - free)} billable × ${rupees(s.unit_paise)}`} />
      </div>

      <Section title="Plans" desc={`Priced per employee per month. The first ${free} employees are free on every plan. You are billed for the employees you have on the 1st of the month.`}>
        <div className="grid gap-3 md:grid-cols-3">
          {planList.map((p) => {
            const mine = p.code === s.plan_code;
            return (
              <div key={p.code} className={`rounded-lg border p-4 ${mine ? "border-cx-text" : "border-cx-line"}`}>
                <p className="text-[14px] font-semibold text-cx-text">{p.name}</p>
                <p className="mt-1 text-[20px] font-semibold tabular-nums text-cx-text">{rupees(p.price_paise)}<span className="text-[13px] font-normal text-cx-muted"> per employee a month</span></p>
                <ul className="mt-2 space-y-0.5 text-[12.5px] text-cx-text-2">{(p.features.modules ?? []).map((m) => <li key={m}>{MODULE[m] ?? m}</li>)}</ul>
                <div className="mt-3">
                  {mine ? <span className="text-[13px] text-cx-muted">Your plan</span> : ctx.isOwner ? (
                    <ActionForm action={choosePlan}><input type="hidden" name="plan" value={p.code} /><Submit className={btnGhost} pending="Changing">Choose this plan</Submit></ActionForm>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
        {!ctx.isOwner && <p className="mt-3 text-[12.5px] text-cx-muted">Only the account owner can change the plan.</p>}
      </Section>

      <Section title="Invoices" desc="Eternity sends an invoice each month once your trial is over and you have more than the free employees. Pay by bank transfer or UPI quoting the invoice number; we record the payment and your account stays active." flush>
        {inv.length ? (
          <Table head={[{ label: "Invoice" }, { label: "Month" }, { label: "Employees", right: true }, { label: "Amount", right: true }, { label: "Due" }, { label: "Status" }, { label: "" }]}>
            {inv.map((i) => (
              <tr key={i.id}>
                <td className={td}><Link href={`/settings/billing/invoice/${i.id}`} className={linkCls}>{i.number}</Link></td>
                <td className={td}>{fmtDate(i.period_start)}</td>
                <td className={`${td} text-right tabular-nums`}>{i.quantity}<span className="text-cx-faint"> ({i.free_employees} free)</span></td>
                <td className={`${td} text-right tabular-nums`}>{rupees(i.amount_paise)}</td>
                <td className={td}>{fmtDate(i.due_on)}</td>
                <td className={td}><Status tone={i.status === "paid" ? "ok" : i.status === "open" ? "warn" : "off"}>{i.status === "paid" ? `Paid ${fmtDate(i.paid_at?.slice(0, 10))}` : i.status === "open" ? "Open" : "Cancelled"}</Status></td>
                <td className={`${td} text-right`}>{i.status === "open" && online ? <PayButton invoiceId={i.id} /> : <Link href={`/settings/billing/invoice/${i.id}`} className={btnGhost}>View</Link>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No invoices yet. {s.status === "trial" ? "Your first invoice comes after the trial." : ""}</Empty>}
      </Section>

      <Section title="History" flush>
        {ev.length ? (
          <ul className="divide-y divide-cx-line">
            {ev.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-2 text-[13.5px]">
                <span className="text-cx-text">{EVENT[e.kind] ?? e.kind}{e.amount_paise ? <span className="text-cx-muted">, {rupees(e.amount_paise)}</span> : null}</span>
                <span className="text-[12.5px] text-cx-muted">{fmtDate(e.at.slice(0, 10))}{e.actor_label ? `, ${e.actor_label}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing yet.</Empty>}
      </Section>
      <p className="text-[12.5px] text-cx-faint">Prices are shown before tax.</p>
    </div>
  );
}
