import { Who } from "@/components/who";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fyLabel, kindLabel, rupees } from "@/lib/challan";
import { PageHeader, Section, Table, Empty, td, tdHide, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { allocateMonth, removeAllocation, removeReceipt, setAllocation, voidChallan } from "../actions";
import { ReceiptUpload } from "./receipt-upload";

export const metadata = { title: "Challan" };
export const dynamic = "force-dynamic";

type Alloc = { employee_id: number; code: string; name: string; month: string; amount: number; deducted_on: string; tax_deducted: number | null };
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const mon = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

export default async function ChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r))) redirect("/home");
  const { data: c } = await loose(ctx.db).rpc("challan_get", { p_challan: Number(id) });
  if (!c || c.org_id !== ctx.org.id) notFound();
  const isTds = c.kind === "tds";
  const void_ = !!c.void_at;
  const allocs = (c.allocations ?? []) as Alloc[];
  const q1 = isTds ? new Date(Date.UTC(Number(String(c.fy_start).slice(0, 4)), 3 + (c.quarter - 1) * 3, 1)) : null;
  const months = q1 ? [0, 1, 2].map((i) => new Date(Date.UTC(q1.getUTCFullYear(), q1.getUTCMonth() + i, 1)).toISOString().slice(0, 7)) : [];
  return (
    <div className="max-w-[900px] space-y-6">
      <PageHeader show title={`${kindLabel(c.kind)} challan`} sub={void_ ? `Cancelled: ${c.void_reason}` : `Paid on ${day(c.paid_on)}`}>
        <Link href="/statutory/challans" className={btnGhost}>All challans</Link>
      </PageHeader>

      <Section title="Details">
        <dl className="grid gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-2">
          {isTds ? (<>
            <div><dt className="text-cx-muted">Return</dt><dd>Quarter {c.quarter}, tax year {fyLabel(c.fy_start)}</dd></div>
            <div><dt className="text-cx-muted">BSR code, challan serial, minor head</dt><dd>{c.bsr_code}, {c.serial_no}, {c.minor_head}</dd></div>
            <div><dt className="text-cx-muted">Income tax</dt><dd className="tabular-nums">{rupees(c.tax_amt)}</dd></div>
            <div><dt className="text-cx-muted">Interest, fee, penalty</dt><dd className="tabular-nums">{rupees(c.interest_amt)}, {rupees(c.fee_amt)}, {rupees(c.penalty_amt)}</dd></div>
          </>) : (<>
            <div><dt className="text-cx-muted">For</dt><dd>{c.period ? mon(c.period) : ""}{c.state ? `, ${c.state}` : ""}</dd></div>
            <div><dt className="text-cx-muted">Reference</dt><dd>{c.trrn ? `TRRN ${c.trrn}` : c.challan_no ? `Challan ${c.challan_no}` : c.ref_no ?? ""}</dd></div>
          </>)}
          <div><dt className="text-cx-muted">Total paid</dt><dd className="tabular-nums">{rupees(c.amount)}</dd></div>
          {c.note && <div><dt className="text-cx-muted">Note</dt><dd>{c.note}</dd></div>}
        </dl>
      </Section>

      <Section title="Receipt">
        {c.has_receipt ? (
          <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
            <a href={`/statutory/challans/receipt/${c.id}`} target="_blank" rel="noreferrer" className={linkCls}>{c.receipt_name || "Open the receipt"}</a>
            {!void_ && (
              <ActionForm action={removeReceipt}><input type="hidden" name="id" value={c.id} /><Submit className={btnDanger} pending="Removing">Remove</Submit></ActionForm>
            )}
          </div>
        ) : <p className="text-[13.5px] text-cx-muted">No receipt attached.</p>}
        {!void_ && <div className="mt-3"><ReceiptUpload challanId={c.id} /></div>}
      </Section>

      {isTds && (
        <Section title="People on this challan" desc={`${rupees(c.allocated)} of ${rupees(c.tax_amt)} put on people. Used in Form 130 Part A and Form 138.`} flush>
          {allocs.length === 0 ? <Empty>No one is on this challan yet.</Empty> : (
            <Table head={[{ label: "Name" }, { label: "ID no.", hide: true }, { label: "Month" }, { label: "Tax on this challan", right: true }, { label: "Tax deducted that month", right: true }, { label: "Date of deduction" }, { label: "" }]}>
              {allocs.map((a) => (
                <tr key={a.employee_id + a.month}>
                  <td className={td}><Who id={a.code} name={a.name} /></td><td className={tdHide}>{a.code}</td>
                  <td className={td}>{mon(a.month)}</td>
                  <td className={td + " text-right tabular-nums"}>{rupees(a.amount)}</td>
                  <td className={td + " text-right tabular-nums"}>{a.tax_deducted == null ? "none posted" : rupees(a.tax_deducted)}</td>
                  <td className={td}>{day(a.deducted_on)}</td>
                  <td className={td + " text-right"}>{!void_ && (
                    <ActionForm action={removeAllocation}>
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="employee_id" value={a.employee_id} /><input type="hidden" name="month" value={a.month} />
                      <Submit className="text-[13px] text-cx-muted hover:text-cx-bad hover:underline" pending="Removing">Take off</Submit>
                    </ActionForm>)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}

      {isTds && !void_ && (
        <Section title="Put people on this challan">
          <ActionForm action={allocateMonth} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={c.id} />
            <div><label className={labelCls} htmlFor="a_month">Everyone&apos;s tax for</label>
              <select required id="a_month" name="month" className={inputCls} defaultValue={months[0]}>{months.map((m) => <option key={m} value={m}>{mon(m + "-01")}</option>)}</select></div>
            <Submit className={btnPrimary} pending="Putting on">Put the whole month on this challan</Submit>
          </ActionForm>
          <p className="mt-2 text-[12.5px] text-cx-muted">Adds the month&apos;s tax that is not on any challan yet. If it is more than this challan, nothing changes.</p>
          <ActionForm action={setAllocation} className="mt-5 flex flex-wrap items-end gap-3" reset>
            <input type="hidden" name="id" value={c.id} />
            <div><label className={labelCls} htmlFor="s_code">Employee number</label><input id="s_code" name="code" required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="s_month">Month</label>
              <select required id="s_month" name="month" className={inputCls} defaultValue={months[0]}>{months.map((m) => <option key={m} value={m}>{mon(m + "-01")}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="s_amt">Tax on this challan</label><input id="s_amt" name="amount" type="number" min={0} step="0.01" required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="s_ded">Date of deduction (optional)</label><input id="s_ded" name="deducted_on" type="date" className={inputCls} /></div>
            <Submit className={btnGhost} pending="Saving">Put one person</Submit>
          </ActionForm>
          <p className="mt-2 text-[12.5px] text-cx-muted">To split a person&apos;s month over two challans, or change one amount. Without a date, the last day of the month is used.</p>
        </Section>
      )}

      {!void_ && (
        <Section title="Cancel this challan" desc="For a challan entered by mistake. It stays on record as cancelled.">
          <ActionForm action={voidChallan} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={c.id} />
            <div className="min-w-[260px] flex-1"><label className={labelCls} htmlFor="v_reason">Why</label><input id="v_reason" name="reason" required maxLength={300} className={inputCls} /></div>
            <Submit className={btnDanger} pending="Cancelling">Cancel government payment</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
