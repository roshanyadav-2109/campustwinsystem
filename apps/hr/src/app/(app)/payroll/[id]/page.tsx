import { Who } from "@/components/who";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loose } from "@/lib/loose";
import { requirePayOrOwner, canManagePay, inr, monthLabel, periodLabel, money, FREQ, RUN_STATUS, withCampusTotals, type CampusTotals } from "@/lib/payroll";
import { PageHeader, Section, Table, td, tdHide, Empty, Kpi, Chip, kpiStrip, inputCls, labelCls, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { onPhone } from "@/phone/on-phone";
import { PhonePayslips, PhoneTotals } from "@/phone/pay-month";
import { Panel } from "@/components/panel";
import { Pic } from "@/components/pic";
import { PaySteps } from "@/components/payroll/steps";
import { CalculateChunked } from "@/components/payroll/calculate-chunked";
import { PayoutRunner } from "@/components/payroll/payout-runner";
import { setRunFx, calculateRun, submitRun, approveRun, sendBackRun, markPaid, reverseRun, deleteRun } from "../actions";

export const metadata = { title: "Monthly salary" };
export const dynamic = "force-dynamic";

type Run = {
  id: number; month: string; frequency: string; period_start: string; period_end: string; status: string; employee_count: number; total_gross: number | null; total_deduction: number | null; total_net: number | null;
  employer_cost_amount: number | null; prepared_by: string | null; calculated_by: string | null; submitted_by: string | null; approved_by: string | null; note: string | null;
};
type Check = { severity: string; kind: string; employee_id: number; employee: string; message: string };
type Slip = { payslip_id: number; code: string; full_name: string; department: string | null; paid_days: number; lop_days: number; gross: number; deduction: number; net: number; held: boolean };
type Diff = { employee_id: number; code: string; full_name: string; prev_net: number | null; net: number | null; diff: number; change: string };
type Held = { waiting: number; total: number; made_recently: number; without_bank: number };
type BankCheck = { rows: number; total: number; neft: number; rtgs: number; internal: number; skipped: { code: string; name: string; reason: string }[]; warnings: string[] };
const BANK_FORMATS: [string, string][] = [["generic", "Plain CSV"], ["hdfc", "HDFC"], ["icici", "ICICI"], ["sbi", "SBI"], ["axis", "Axis"], ["kotak", "Kotak"]];
type PayRow = { id: number; code: string; name: string; amount: number; mode: string; status: string; reason: string | null; attempt: number; utr: string | null };
type PayoutState = { connected: boolean; provider?: string; mode?: string; counts: Record<string, number>; rows: PayRow[]; not_started: number; can_pay: boolean };
type Fx = { currency: string; rate: number | null; note: string | null; people: number };
type Outside = { code: string; name: string; currency: string; fx_rate: number; net_fx: number; net_inr: number };
type Later = { id: number; month: string; status: string };
type Total = { dimension: string; name: string; employees: number | null; gross: number | null; deduction: number | null; net: number | null; employer_cost: number | null };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requirePayOrOwner();
  const db = loose(ctx.db);
  const [{ data: run }, { data: ct }] = await Promise.all([
    db.from("payroll_run").select("*").eq("id", Number(id)).eq("org_id", ctx.org.id).maybeSingle(),
    db.rpc("run_campus_totals", { p_org: ctx.org.id }),
  ]);
  if (!run) notFound();
  // 0900: someone limited to some campuses sees the totals of their campuses only
  const r = withCampusTotals(run as Run, (ct ?? null) as CampusTotals);
  const manage = canManagePay(ctx);
  const detail = ctx.canSeePay;
  const isHead = ctx.roles.includes("hr_head");
  // a big organisation is calculated in ranges with a progress label (each call is short)
  const { count: headcount } = manage && (r.status === "draft" || r.status === "calculated")
    ? await ctx.db.from("employee").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id)
    : { count: 0 };
  const big = (headcount ?? 0) > 600;
  const final = r.status === "approved" || r.status === "paid";
  const mine = [r.prepared_by, r.calculated_by, r.submitted_by].includes(ctx.userId);

  const wantHeld = final && (manage || ctx.roles.includes("accounts"));
  const [checks, slips, diffs, totals, heldRes, bankRes, laterRes, payoutRes, fxRes, outRes] = await Promise.all([
    detail && r.status !== "reversed" ? db.rpc("run_checks", { p_run: r.id }) : Promise.resolve({ data: [] }),
    detail && (manage || final) ? db.rpc("payroll_register", { p_run: r.id }) : Promise.resolve({ data: [] }),
    manage && !final && r.status !== "reversed" ? db.rpc("run_compare", { p_run: r.id }) : Promise.resolve({ data: [] }),
    final || manage ? db.rpc("run_totals", { p_run: r.id }) : Promise.resolve({ data: [] }),
    wantHeld ? db.rpc("held_payout_status", { p_org: ctx.org.id }) : Promise.resolve({ data: null }),
    final && (manage || ctx.roles.includes("accounts")) ? db.rpc("bank_check", { p_run: r.id, p_format: "generic" }) : Promise.resolve({ data: null }),
    final && isHead ? db.from("payroll_run").select("id, month, status").eq("org_id", ctx.org.id).gt("month", r.month).in("status", ["approved", "paid"]).order("month", { ascending: false }) : Promise.resolve({ data: [] }),
    final && (manage || ctx.roles.includes("accounts")) ? db.rpc("payout_status", { p_run: r.id }) : Promise.resolve({ data: null }),
    detail && manage && r.status !== "reversed" ? db.rpc("run_fx_get", { p_run: r.id }) : Promise.resolve({ data: [] }),
    detail && (manage || (final && ctx.roles.includes("accounts"))) && r.status !== "reversed" ? db.rpc("run_outside", { p_run: r.id }) : Promise.resolve({ data: [] }),
  ]);
  const fxRows = (fxRes.data ?? []) as Fx[];
  const outside = (outRes.data ?? []) as Outside[];
  const payout = (payoutRes.data ?? null) as PayoutState | null;
  const held = (heldRes.data ?? null) as Held | null;
  const later = (laterRes.data ?? []) as Later[];
  const bank = (bankRes.data ?? null) as BankCheck | null;
  const chk = (checks.data ?? []) as Check[];
  const rows = (slips.data ?? []) as Slip[];
  const dif = (diffs.data ?? []) as Diff[];
  const tot = (totals.data ?? []) as Total[];
  const blocks = chk.filter((c) => c.severity === "block").length;

  const phone = await onPhone();
  const payslips = detail && (phone && rows.length ? <PhonePayslips rows={rows} /> : (
        <Section title="Payslips" flush>
          {rows.length ? (
            <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "Paid days", right: true }, { label: "Unpaid days", right: true }, { label: "Before cuts", right: true }, { label: "Money cut", right: true }, { label: "Take-home pay", right: true }, { label: "" }]}>
              {rows.map((s) => (
                <tr key={s.payslip_id}>
                  <td className={td}><Who id={s.code} name={s.full_name}>{s.held && <Chip tone="warn">On hold</Chip>}</Who></td><td className={tdHide}>{s.code}</td>
                  <td className={`${td} text-right tabular-nums`}>{s.paid_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{s.lop_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.gross)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.deduction)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.net)}</td>
                  <td className={`${td} text-right`}><Link href={`/print/payslip/${s.payslip_id}`} className="font-medium text-cx-link hover:underline">Payslip</Link></td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{r.status === "draft" ? "Press Calculate to see payslips." : "No payslips."}</Empty>}
        </Section>
  ));
  // the same warning for many people is one line with their names behind it
  const grouped = [...chk.reduce((m, c) => { const k = `${c.severity}|${c.message}`; m.set(k, [...(m.get(k) ?? []), c]); return m; }, new Map<string, Check[]>()).values()];

  return (
    <div className="space-y-3">
      <PageHeader show title={`Salary, ${periodLabel(r)}`} back={{ href: "/payroll", label: "All months" }}>
        <Chip tone={final ? "ok" : r.status === "reversed" ? "bad" : "warn"}>{RUN_STATUS[r.status] ?? r.status}</Chip>
        {r.frequency !== "monthly" && <Chip tone="off">{FREQ[r.frequency] ?? r.frequency}</Chip>}
        {detail && final && <a href={`/api/payroll/file?kind=register&run=${r.id}`} className={btnGhost}>Download list</a>}
        {manage && final && isHead && (
          <Panel button="Cancel this salary" title="Cancel this salary" className={btnDanger}>
            {later.length > 0 ? (
              <p className="text-[14px] leading-6">
                First cancel the later {later.length === 1 ? "month" : "months"}, newest first:{" "}
                {later.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/payroll/${x.id}`} className="font-medium text-cx-link hover:underline">{monthLabel(x.month)}</Link></span>)}.
              </p>
            ) : (
              <ActionForm action={reverseRun} className="space-y-4">
                <input type="hidden" name="run" value={r.id} />
                <div><label htmlFor="why" className={labelCls}>Why cancel it?</label><input id="why" name="reason" required className={inputCls} /></div>
                <Submit className={`${btnDanger} w-full`} pending="Cancelling">Cancel this salary</Submit>
              </ActionForm>
            )}
          </Panel>
        )}
      </PageHeader>

      <div className={phone ? "grid grid-cols-2 gap-2 [&>:last-child]:col-span-2" : kpiStrip}>
        <Kpi label="People" value={r.employee_count} pic="people" />
        <Kpi label="Before cuts" value={r.total_gross == null ? "N/A" : `₹${inr(r.total_gross)}`} pic="wallet" />
        <Kpi label="Money cut" value={r.total_deduction == null ? "N/A" : `₹${inr(r.total_deduction)}`} pic="out" />
        <Kpi label="Take-home pay" value={r.total_net == null ? "N/A" : `₹${inr(r.total_net)}`} pic="money" />
        <Kpi label="Total cost to you" value={r.employer_cost_amount == null ? "N/A" : `₹${inr(r.employer_cost_amount)}`} pic="bank" />
      </div>

      {r.status !== "reversed" && <section aria-label="Steps" className="edge rounded-xl bg-white px-5 py-5"><div className="mx-auto max-w-[760px]"><PaySteps status={r.status} /></div></section>}

      {manage && fxRows.length > 0 && (
        <Section title="Exchange rates" desc="For people paid in another currency. A fixed rate set on a person is used instead.">
          <div className="space-y-3">
            {fxRows.map((x) => (
              <ActionForm key={x.currency} action={setRunFx} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="run" value={r.id} />
                <input type="hidden" name="currency" value={x.currency} />
                <div className="w-28 text-[13px] text-cx-text">{x.currency}<span className="block text-[12px] text-cx-faint">{x.people} {x.people === 1 ? "person" : "people"}</span></div>
                <div><label htmlFor={`fx-${x.currency}`} className={labelCls}>Rupees for 1 {x.currency}</label>
                  <input id={`fx-${x.currency}`} name="rate" inputMode="decimal" required defaultValue={x.rate ?? ""} disabled={r.status !== "draft" && r.status !== "calculated"} className={inputCls} /></div>
                <div><label htmlFor={`fxn-${x.currency}`} className={labelCls}>Source (optional)</label>
                  <input id={`fxn-${x.currency}`} name="note" maxLength={200} defaultValue={x.note ?? ""} disabled={r.status !== "draft" && r.status !== "calculated"} className={inputCls} /></div>
                {(r.status === "draft" || r.status === "calculated") && <Submit className={btnGhost} pending="Saving">Save rate</Submit>}
                {x.rate === null && <p className="text-[12.5px] text-cx-bad">No rate yet: the run cannot be calculated.</p>}
              </ActionForm>
            ))}
          </div>
        </Section>
      )}

      {outside.length > 0 && (
        <Section title="Paid by you, outside the bank file" desc="Pay these people yourself." flush>
          <Table head={[{ label: "Name" }, { label: "ID no.", hide: true }, { label: "Rate", right: true }, { label: "Take-home pay", right: true }, { label: "In rupees", right: true }]}>
            {outside.map((o) => (
              <tr key={o.code}>
                <td className={td}><Who id={o.code} name={o.name} /></td><td className={tdHide}>{o.code}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(o.fx_rate)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(o.currency, o.net_fx)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(o.net_inr)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {manage && r.status !== "paid" && r.status !== "reversed" && (
        <Section title="Next step" desc={final ? undefined : "Another HR Head must approve. Whoever prepared it cannot."}>
          <div className="flex flex-wrap items-start gap-4">
            {(r.status === "draft" || r.status === "calculated") && (
              big ? <CalculateChunked run={r.id} label={r.status === "draft" ? "Calculate" : "Calculate again"} /> : (
              <ActionForm action={calculateRun}>
                <input type="hidden" name="run" value={r.id} />
                <Submit className={btnPrimary} pending="Calculating">{r.status === "draft" ? "Calculate" : "Calculate again"}</Submit>
              </ActionForm>)
            )}
            {r.status === "calculated" && (
              <ActionForm action={submitRun}>
                <input type="hidden" name="run" value={r.id} />
                <Submit className={btnGhost} pending="Submitting">Submit for approval</Submit>
                {blocks > 0 && <p className="mt-1 text-[12.5px] text-cx-bad">{blocks} {blocks === 1 ? "problem" : "problems"} to fix first.</p>}
              </ActionForm>
            )}
            {r.status === "submitted" && isHead && (
              <>
                <ActionForm action={approveRun}>
                  <input type="hidden" name="run" value={r.id} />
                  <Submit className={btnPrimary} pending="Approving">Approve salary</Submit>
                  {mine && <p className="mt-1 text-[12.5px] text-cx-muted">You prepared this, so another HR Head must approve it.</p>}
                </ActionForm>
                <ActionForm action={sendBackRun} className="flex items-end gap-2">
                  <input type="hidden" name="run" value={r.id} />
                  <input name="note" aria-label="Reason" placeholder="Reason" className={inputCls} />
                  <Submit className={btnGhost} pending="Sending">Send back</Submit>
                </ActionForm>
              </>
            )}
            {r.status === "submitted" && !isHead && <p className="text-[13px] text-cx-muted">Waiting for an HR Head to approve.</p>}
            {r.status === "approved" && (
              <ActionForm action={markPaid} className="flex items-end gap-2">
                <input type="hidden" name="run" value={r.id} />
                <div><label htmlFor="ref" className={labelCls}>Bank reference</label><input id="ref" name="ref" maxLength={100} className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Saving">Mark paid</Submit>
              </ActionForm>
            )}
            {(r.status === "draft" || r.status === "calculated") && (
              <ActionForm action={deleteRun}>
                <input type="hidden" name="run" value={r.id} />
                <Submit className={btnDanger} pending="Deleting">Delete this salary</Submit>
              </ActionForm>
            )}
          </div>
        </Section>
      )}

      {!manage && ctx.roles.includes("accounts") && r.status === "approved" && (
        <Section title="Payment" desc="Enter the bank reference once salaries are paid.">
          <ActionForm action={markPaid} className="flex items-end gap-2">
            <input type="hidden" name="run" value={r.id} />
            <div><label htmlFor="ref" className={labelCls}>Bank reference</label><input id="ref" name="ref" maxLength={100} className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Saving">Mark paid</Submit>
          </ActionForm>
        </Section>
      )}

      {final && payslips}

      {final && (
        <Section title="Bank file">
          {bank && (
            <div className="mb-3 space-y-2 text-[13px] text-cx-text-2">
              <div className="flex items-center gap-4">
                <Pic name="bank" size={64} />
                <p className="text-[14px]"><b className="block text-[22px] font-bold leading-8 tracking-[-0.02em] tabular-nums text-cx-text">{bank.rows} {bank.rows === 1 ? "payment" : "payments"} ready</b>{bank.rows > 0 && <>₹{inr(bank.total)} in all, {bank.neft} by NEFT, {bank.rtgs} by RTGS{bank.internal > 0 ? `, ${bank.internal} inside the bank` : ""}</>}</p>
              </div>
              {bank.skipped.length > 0 && (
                <details className="group rounded-lg bg-[#fff0df] px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center gap-3 text-[14px] text-cx-text [&::-webkit-details-marker]:hidden"><b className="flex-1 font-semibold">{bank.skipped.length} {bank.skipped.length === 1 ? "person" : "people"} left out</b><Icon name="chevron-right" size={15} className="transition-transform group-open:rotate-90" /></summary>
                  <ul className="mt-2 space-y-1 text-cx-text">
                    {bank.skipped.slice(0, 50).map((x) => <li key={x.code}><Who id={x.code} name={x.name} small={x.reason} /></li>)}
                    {bank.skipped.length > 50 && <li>and {bank.skipped.length - 50} more</li>}
                  </ul>
                </details>
              )}
              {bank.warnings.map((w) => <p key={w}>Note: {w}.</p>)}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {BANK_FORMATS.map(([k, l]) => (
              <a key={k} href={`/api/payroll/file?kind=bank&run=${r.id}&format=${k}`} className={btnGhost}>{l}</a>
            ))}
          </div>
          <p className="mt-2 text-[12.5px] text-cx-muted">
            No bank has confirmed these layouts (HDFC, ICICI, SBI, Axis, Kotak). Compare with your bank&apos;s sample file and upload a small test file first. Choose the account and payment date on your bank&apos;s screen.
          </p>
        </Section>
      )}

      {final && payout?.connected && (
        <Section title="Pay salaries" desc={`Paid from your own ${payout.provider} account in ${payout.mode} mode. Eternity never holds the money. Held salaries and people with missing or invalid bank details are left out.`}>
          <PayoutRunner run={r.id} live={payout.mode === "live"} canPay={payout.can_pay} failed={(payout.counts.failed ?? 0) + (payout.counts.reversed ?? 0)}
            pending={Object.keys(payout.counts).length > 0 && (payout.counts.queued ?? 0) > 0} />
          {Object.keys(payout.counts).length > 0 && (
            <p className="mt-3 text-[13px] text-cx-text-2">
              {(["queued", "processing", "paid", "failed", "reversed"] as const).filter((k) => payout.counts[k]).map((k) => `${payout.counts[k]} ${k}`).join(", ")}
              {payout.not_started > 0 ? `, ${payout.not_started} not started` : ""}. The run is marked paid when every payment has gone through.
            </p>
          )}
          {payout.rows.filter((x) => x.status !== "paid").length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[13px] text-cx-text-2">
              {payout.rows.filter((x) => x.status !== "paid").slice(0, 100).map((x) => <li key={x.id}><Who id={x.code} name={x.name} small={`${x.status}${x.reason ? `, ${x.reason}` : ""}${x.attempt > 1 ? ` (attempt ${x.attempt})` : ""}`} /></li>)}
            </ul>
          )}
        </Section>
      )}
      {final && payout && !payout.connected && isHead && (
        <p className="text-[13px] text-cx-muted">To pay salaries from here, <Link href="/settings/payments" className="font-medium text-cx-link hover:underline">connect your payout account</Link>.</p>
      )}

      {wantHeld && held && (held.waiting > 0 || held.made_recently > 0 || held.without_bank > 0) && (
        <Section title="Salaries no longer on hold" desc="They go in a separate bank file.">
          <p className="text-[13.5px] text-cx-text-2">
            {held.waiting > 0 ? `${held.waiting} ${held.waiting === 1 ? "person is" : "people are"} waiting to be paid, Rs ${inr(held.total)} in all.` : "Nobody is waiting."}
            {held.without_bank > 0 ? ` ${held.without_bank} more ${held.without_bank === 1 ? "has" : "have"} no bank details saved and cannot go in the file.` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {held.waiting > 0 && <a href="/api/payroll/file?kind=held" className={btnPrimary}>Download their bank file</a>}
            {held.waiting > 0 && BANK_FORMATS.slice(1).map(([k, l]) => <a key={k} href={`/api/payroll/file?kind=held&format=${k}`} className={btnGhost}>{l}</a>)}
            {held.made_recently > 0 && <a href="/api/payroll/file?kind=held&again=1" className={btnGhost}>Download the last file again</a>}
          </div>
          <p className="mt-2 text-[12.5px] text-cx-muted">Each person goes in one file only, so nobody is paid twice. Compare it with your bank&apos;s sample first.</p>
        </Section>
      )}

      {chk.length > 0 && (
        <Section title={final ? "Checks at approval" : "Checks"} desc={r.status === "draft" || r.status === "calculated" ? "Fix the red ones first." : undefined} flush>
          <ul className="divide-y divide-cx-line px-5 pb-2">
            {grouped.map((g) => (
              <li key={g[0].severity + g[0].message}>
                <details className="group py-3.5">
                  <summary className="flex cursor-pointer list-none items-center gap-4 text-[14px] [&::-webkit-details-marker]:hidden">
                    <Chip tone={g[0].severity === "block" ? "bad" : g[0].severity === "warn" ? "warn" : "off"}>{g[0].severity === "block" ? "Fix" : g[0].severity === "warn" ? "Look" : "Note"}</Chip>
                    <span className="min-w-0 flex-1">{g[0].message}</span>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{g.length} {g.length === 1 ? "person" : "people"}</span>
                    <Icon name="chevron-right" size={15} className="shrink-0 transition-transform group-open:rotate-90" />
                  </summary>
                  <p className="flex flex-wrap gap-x-6 gap-y-3 pt-3.5 text-[13.5px]">{g.map((c, i) => <Who key={i} id={c.employee_id} name={c.employee} size={28} />)}</p>
                </details>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {dif.length > 0 && (
        <Section title="Changed from last month" flush>
          <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "Last month", right: true }, { label: "This month", right: true }, { label: "Change", right: true }, { label: "" }]}>
            {dif.map((d) => (
              <tr key={d.employee_id}>
                <td className={td}><Who id={d.employee_id} name={d.full_name} /></td><td className={tdHide}>{d.code}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.prev_net)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.net)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.diff)}</td>
                <td className={td}>{d.change === "changed" ? "" : d.change}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {tot.length > 0 && (phone && detail ? <PhoneTotals rows={tot} /> : (
        <Section title="Totals by department and place" desc={detail ? undefined : "The account owner sees totals only, not each person's salary."} flush>
          <Table head={[{ label: "" }, { label: "Name" }, { label: "People", right: true }, { label: "Before cuts", right: true }, { label: "Money cut", right: true }, { label: "Take-home pay", right: true }, { label: "Total cost to you", right: true }]}>
            {tot.map((t, i) => (
              <tr key={i}>
                <td className={td}>{t.dimension === "department" ? "Department" : t.dimension === "total" ? "Total" : "Place"}</td>
                <td className={td}>{t.name}</td>
                <td className={`${td} text-right tabular-nums`}>{t.employees ?? "fewer than 3"}</td>
                <td className={`${td} text-right tabular-nums`}>{t.gross == null ? "" : inr(t.gross)}</td>
                <td className={`${td} text-right tabular-nums`}>{t.deduction == null ? "" : inr(t.deduction)}</td>
                <td className={`${td} text-right tabular-nums`}>{t.net == null ? "" : inr(t.net)}</td>
                <td className={`${td} text-right tabular-nums`}>{t.employer_cost == null ? "" : inr(t.employer_cost)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      ))}

      {!final && payslips}
    </div>
  );
}
