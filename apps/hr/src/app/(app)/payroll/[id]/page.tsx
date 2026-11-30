import Link from "next/link";
import { notFound } from "next/navigation";
import { loose } from "@/lib/loose";
import { requirePayOrOwner, canManagePay, inr, monthLabel, periodLabel, money, FREQ, RUN_STATUS } from "@/lib/payroll";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip, inputCls, labelCls, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CalculateChunked } from "@/components/payroll/calculate-chunked";
import { PayoutRunner } from "@/components/payroll/payout-runner";
import { setRunFx, calculateRun, submitRun, approveRun, sendBackRun, markPaid, reverseRun, deleteRun } from "../actions";

export const metadata = { title: "Payroll run" };
export const dynamic = "force-dynamic";

type Run = {
  id: number; month: string; frequency: string; period_start: string; period_end: string; status: string; employee_count: number; total_gross: number; total_deduction: number; total_net: number;
  employer_cost_amount: number; prepared_by: string | null; calculated_by: string | null; submitted_by: string | null; approved_by: string | null; note: string | null;
};
type Check = { severity: string; kind: string; employee_id: number; employee: string; message: string };
type Slip = { payslip_id: number; code: string; full_name: string; department: string | null; paid_days: number; lop_days: number; gross: number; deduction: number; net: number; held: boolean };
type Diff = { employee_id: number; code: string; full_name: string; prev_net: number | null; net: number | null; diff: number; change: string };
type Held = { waiting: number; total: number; made_recently: number; without_bank: number };
type BankCheck = { rows: number; total: number; neft: number; rtgs: number; internal: number; skipped: { code: string; name: string; reason: string }[]; warnings: string[] };
const BANK_FORMATS: [string, string][] = [["generic", "Generic CSV"], ["hdfc", "HDFC"], ["icici", "ICICI"], ["sbi", "SBI"], ["axis", "Axis"], ["kotak", "Kotak"]];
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
  const { data: run } = await db.from("payroll_run").select("*").eq("id", Number(id)).eq("org_id", ctx.org.id).maybeSingle();
  if (!run) notFound();
  const r = run as Run;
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

  return (
    <div className="space-y-4">
      <PageHeader title={`Payroll, ${periodLabel(r)}`} sub={`${FREQ[r.frequency] ?? r.frequency}, ${RUN_STATUS[r.status] ?? r.status}`}>
        <Link href="/payroll" className={btnGhost}>All runs</Link>
        {detail && final && <a href={`/api/payroll/file?kind=register&run=${r.id}`} className={btnGhost}>Download register</a>}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="People" value={r.employee_count} />
        <Kpi label="Gross" value={inr(r.total_gross)} />
        <Kpi label="Deductions" value={inr(r.total_deduction)} />
        <Kpi label="Net pay" value={inr(r.total_net)} />
        <Kpi label="Cost to employer" value={inr(r.employer_cost_amount)} />
      </div>

      {manage && fxRows.length > 0 && (
        <Section title="Exchange rates" desc="People paid in another currency need the rate for this run: rupees for one unit. Statutory deductions and the accounts journal are in rupees. A fixed rate on a person overrides it.">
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
        <Section title="Paid outside the system" desc="These people are paid in another currency. They are left out of the bank file and salary payouts: pay them yourself." flush>
          <Table head={[{ label: "Code" }, { label: "Name" }, { label: "Rate", right: true }, { label: "Net pay", right: true }, { label: "In rupees", right: true }]}>
            {outside.map((o) => (
              <tr key={o.code}>
                <td className={td}>{o.code}</td><td className={td}>{o.name}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(o.fx_rate)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(o.currency, o.net_fx)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(o.net_inr)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {manage && (
        <Section title="Steps" desc="Calculate, check, submit. A different HR Head approves; whoever prepared, calculated or submitted cannot.">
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
                {blocks > 0 && <p className="mt-1 text-[12.5px] text-cx-bad">{blocks} problem(s) must be fixed first.</p>}
              </ActionForm>
            )}
            {r.status === "submitted" && isHead && (
              <>
                <ActionForm action={approveRun}>
                  <input type="hidden" name="run" value={r.id} />
                  <Submit className={btnPrimary} pending="Approving">Approve run</Submit>
                  {mine && <p className="mt-1 text-[12.5px] text-cx-muted">You prepared, calculated or submitted this run, so another HR Head must approve it.</p>}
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
                <Submit className={btnDanger} pending="Deleting">Delete run</Submit>
              </ActionForm>
            )}
            {final && isHead && later.length > 0 && (
              <p className="max-w-[460px] text-[13px] text-cx-text-2">
                To reverse this run, first reverse the later {later.length === 1 ? "month" : "months"}, latest first:{" "}
                {later.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/payroll/${x.id}`} className="font-medium text-cx-link hover:underline">{monthLabel(x.month)}</Link></span>)}.
                The system refuses to reverse a month while a later one stands (a run for another place only is the exception).
              </p>
            )}
            {final && isHead && (
              <ActionForm action={reverseRun} className="flex items-end gap-2">
                <input type="hidden" name="run" value={r.id} />
                <div><label htmlFor="why" className={labelCls}>Reason to reverse</label><input id="why" name="reason" required className={inputCls} /></div>
                <Submit className={btnDanger} pending="Reversing">Reverse run</Submit>
              </ActionForm>
            )}
          </div>
        </Section>
      )}

      {!manage && ctx.roles.includes("accounts") && r.status === "approved" && (
        <Section title="Payment" desc="Once the salaries are paid from the bank, record the bank reference here. Accounts cannot approve a run.">
          <ActionForm action={markPaid} className="flex items-end gap-2">
            <input type="hidden" name="run" value={r.id} />
            <div><label htmlFor="ref" className={labelCls}>Bank reference</label><input id="ref" name="ref" maxLength={100} className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Saving">Mark paid</Submit>
          </ActionForm>
        </Section>
      )}

      {final && (
        <Section title="Bank file" desc="Salary transfer file for your bank. Held salaries, people without bank details and rows that fail a check are left out and listed below.">
          {bank && (
            <div className="mb-3 space-y-2 text-[13px] text-cx-text-2">
              <p>
                <span className="font-medium text-cx-text">Pre-export check:</span> {bank.rows} {bank.rows === 1 ? "payment" : "payments"} ready, {inr(bank.total)} in all
                ({bank.neft} by NEFT, {bank.rtgs} by RTGS from {inr(200000)}{bank.internal > 0 ? `, ${bank.internal} within the bank` : ""}).
                Checked: IFSC format, account length (9 to 18), amount above zero, name cleaned to plain characters (35 at most).
              </p>
              {bank.skipped.length > 0 && (
                <div>
                  <p className="font-medium text-cx-text">Left out of the file ({bank.skipped.length})</p>
                  <ul className="mt-1 list-disc pl-5">
                    {bank.skipped.slice(0, 50).map((x) => <li key={x.code}>{x.code} {x.name}: {x.reason}</li>)}
                    {bank.skipped.length > 50 && <li>and {bank.skipped.length - 50} more</li>}
                  </ul>
                </div>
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
            Unverified layouts: HDFC, ICICI, SBI, Axis and Kotak give their upload format only to their own corporate customers, so these columns are
            our best-documented guess and no bank has confirmed them. Check with your bank&apos;s sample file before first use, and upload a small test file
            first. The generic CSV is our own plain layout (employee code, name, account, IFSC, bank, amount, narration, mode). Files hold no formulas;
            the debit account and the payment date are chosen in your bank&apos;s screen. Pay by IMPS is not made here.
          </p>
        </Section>
      )}

      {final && payout?.connected && (
        <Section title="Pay salaries" desc={`Paid from your own ${payout.provider} account in ${payout.mode} mode. Eternity never holds the money. Held salaries are not paid; people with missing or invalid bank details are left out and listed.`}>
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
              {payout.rows.filter((x) => x.status !== "paid").slice(0, 100).map((x) => <li key={x.id}>{x.code} {x.name}: {x.status}{x.reason ? `, ${x.reason}` : ""}{x.attempt > 1 ? ` (attempt ${x.attempt})` : ""}</li>)}
            </ul>
          )}
        </Section>
      )}
      {final && payout && !payout.connected && isHead && (
        <p className="text-[13px] text-cx-muted">To pay salaries from here, <Link href="/settings/payments" className="font-medium text-cx-link hover:underline">connect your payout account</Link>.</p>
      )}

      {wantHeld && held && (held.waiting > 0 || held.made_recently > 0 || held.without_bank > 0) && (
        <Section title="Salaries released from hold" desc="Salary held when a run was approved is paid in a separate bank file once it is released. Each person goes into one file only.">
          <p className="text-[13.5px] text-cx-text-2">
            {held.waiting > 0 ? `${held.waiting} ${held.waiting === 1 ? "person is" : "people are"} waiting to be paid, Rs ${inr(held.total)} in all.` : "Nobody is waiting for a supplementary file."}
            {held.without_bank > 0 ? ` ${held.without_bank} more ${held.without_bank === 1 ? "has" : "have"} no bank details saved and cannot go in the file.` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {held.waiting > 0 && <a href="/api/payroll/file?kind=held" className={btnPrimary}>Download supplementary bank file</a>}
            {held.waiting > 0 && BANK_FORMATS.slice(1).map(([k, l]) => <a key={k} href={`/api/payroll/file?kind=held&format=${k}`} className={btnGhost}>{l}</a>)}
            {held.made_recently > 0 && <a href="/api/payroll/file?kind=held&again=1" className={btnGhost}>Download the last file again</a>}
          </div>
          <p className="mt-2 text-[12.5px] text-cx-muted">Making the file records it, so the same people are not paid twice. Check it against your bank&apos;s template before you upload it.</p>
        </Section>
      )}

      {chk.length > 0 && (
        <Section title={final ? "Checks at approval" : "Checks"} desc={r.status === "draft" || r.status === "calculated" ? "Fix the red ones before submitting; the rest are worth a look." : r.status === "submitted" ? "Look through these before approving." : "As they stood when the run was approved."} flush>
          <Table head={[{ label: "" }, { label: "Person" }, { label: "What" }]}>
            {chk.map((c, i) => (
              <tr key={i}>
                <td className={td}>{c.severity === "block" ? "Fix" : c.severity === "warn" ? "Look" : "Note"}</td>
                <td className={td}>{c.employee}</td>
                <td className={td}>{c.message}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {dif.length > 0 && (
        <Section title="Different from last month" flush>
          <Table head={[{ label: "Person" }, { label: "Last month", right: true }, { label: "This month", right: true }, { label: "Change", right: true }, { label: "" }]}>
            {dif.map((d) => (
              <tr key={d.employee_id}>
                <td className={td}>{d.full_name} <span className="text-cx-faint">{d.code}</span></td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.prev_net)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.net)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(d.diff)}</td>
                <td className={td}>{d.change === "changed" ? "" : d.change}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {tot.length > 0 && (
        <Section title="Totals by department and place" desc={detail ? undefined : "Totals only. Individual salaries are not shown to the account owner."} flush>
          <Table head={[{ label: "" }, { label: "Name" }, { label: "People", right: true }, { label: "Gross", right: true }, { label: "Deductions", right: true }, { label: "Net pay", right: true }, { label: "Employer cost", right: true }]}>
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
      )}

      {detail && (
        <Section title="Payslips" flush>
          {rows.length ? (
            <Table head={[{ label: "Person" }, { label: "Paid days", right: true }, { label: "Loss of pay", right: true }, { label: "Gross", right: true }, { label: "Deductions", right: true }, { label: "Net pay", right: true }, { label: "" }]}>
              {rows.map((s) => (
                <tr key={s.payslip_id}>
                  <td className={td}>{s.full_name} <span className="text-cx-faint">{s.code}</span>{s.held && <span className="text-cx-warn"> on hold</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{s.paid_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{s.lop_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.gross)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.deduction)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(s.net)}</td>
                  <td className={`${td} text-right`}><Link href={`/print/payslip/${s.payslip_id}`} className="font-medium text-cx-link hover:underline">Payslip</Link></td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{r.status === "draft" ? "Calculate the run to see payslips." : "No payslips."}</Empty>}
        </Section>
      )}
    </div>
  );
}
