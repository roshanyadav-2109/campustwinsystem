import "server-only";
import * as B from "@/lib/billing";
import { inr, dmy, PLAN_NAME } from "@/lib/sales-shared";
import { Section } from "@/components/console/ui";
import { ContractForm, CountNow, IssuePeriod, TrueupActions } from "@/components/console/contract-forms";

// A customer's contract (1021): the invoice schedule, the counts of active students, true-ups and the renewal date.
const TU: Record<B.Trueup["status"], string> = { draft: "To tell the customer", told: "Customer told", invoiced: "Invoiced", waived: "Waived" };
const periodName = (p: B.Period) => `Year ${p.year}${p.periods === 4 ? `, quarter ${p.period}` : p.periods === 12 ? `, month ${p.period}` : ""}`;

export async function ContractSchedule({ email, customer, live }: { email: string; customer: number; live: boolean }) {
  const r = await B.schedule(email, customer);
  if (!r.contract) return null;
  const k = r.contract;
  const manage = !!r.can_manage;
  const schedule = r.schedule ?? [];
  const counts = r.counts ?? [];
  const trueups = r.trueups ?? [];
  const contracted = k.yearly.find((y) => y.year === Math.min(k.year_now, k.years))?.students ?? 0;
  const unit = k.unit === "user" ? "user" : "student", billed = (c: { students: number; staff?: number }) => Number(c.students) + Number(c.staff ?? 0);
  const active = (r.active_now ?? []).reduce((n, c) => n + billed(c), 0);
  const calc = k.next_year_calc;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Section title="Contract and invoices" desc={`${k.years} year${k.years === 1 ? "" : "s"} · ${PLAN_NAME[k.plan] ?? k.plan} · from ${dmy(k.start)} · renews ${dmy(k.renewal_on)}`} flush>
        <div className="grid gap-px border-b border-cx-line bg-cx-line [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
          {[
            ["Contract year", k.year_now > k.years ? "Ended" : `${k.year_now} of ${k.years}`],
            [`Contracted ${unit}s`, contracted.toLocaleString("en-IN")],
            ["Active now", live ? active.toLocaleString("en-IN") : "-"],
            ["Allowance", `${k.allowance_pct}%`],
            ["Next count", k.next_count ? dmy(k.next_count) : "-"],
          ].map(([l, v]) => (
            <div key={l} className="bg-cx-card px-4 py-3"><p className="text-[12.5px] text-cx-muted">{l}</p><p className="mt-0.5 text-[18px] font-semibold tabular-nums text-cx-text">{v}</p></div>
          ))}
        </div>
        <table className="w-full text-[13.5px]">
          <thead className="border-b border-cx-line bg-cx-raised/60">
            <tr>{["Period", "From", "Invoice", "Amount", ""].map((h, i) => <th key={i} className={`h-9 px-3 text-left text-[13px] font-medium text-cx-text-2 first:pl-5 last:pr-5 ${i === 3 ? "text-right" : ""}`}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-cx-line">
            {schedule.map((p) => (
              <tr key={`${p.year}-${p.period}`}>
                <td className="h-10 px-3 pl-5 text-cx-text">{periodName(p)}</td>
                <td className="px-3 text-cx-text-2">{dmy(p.on)}</td>
                <td className="px-3 text-cx-text-2">{p.invoice ? <a href={`/console/billing/invoices/${p.invoice.id}`} className="text-cx-link hover:underline">{p.invoice.number}</a> : p.state === "to issue" ? <strong className="text-cx-text">To issue</strong> : "Later"}
                  {p.invoice && <span className="text-[12px] text-cx-muted"> · {p.invoice.status === "paid" ? "paid" : p.invoice.status}</span>}</td>
                <td className="px-3 text-right tabular-nums text-cx-text-2">{p.invoice ? inr(p.invoice.total) : p.amount != null ? inr(p.amount) : ""}{p.students ? <span className="block text-[12px] text-cx-muted">{p.students.toLocaleString("en-IN")} {unit}s</span> : null}</td>
                <td className="px-3 pr-5 text-right">{manage && p.state === "to issue" && !p.invoice && <IssuePeriod id={customer} year={p.year} period={p.period} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {calc && (
          <p className="border-t border-cx-line px-5 py-3 text-[13px] text-cx-text-2">
            Year {k.year_now + 1} would be invoiced today on <strong className="text-cx-text">{calc.students.toLocaleString("en-IN")} {unit}s</strong> at {inr(calc.pps)} per {unit} per year ({calc.how}
            {calc.band_pct != null && calc.quote_band_pct != null && calc.band_pct > calc.quote_band_pct ? `; volume band ${calc.band_pct}% instead of ${calc.quote_band_pct}%` : ""}).
            Fewer {unit}s than contracted are not refunded.
          </p>
        )}
      </Section>

      <Section title={unit === "user" ? "Growth in users" : "Student growth"} desc={`${unit === "user" ? "Students on roll, and teachers and staff with a sign-in," : "Active students from CampusTwin (on roll),"} counted on the count date. Extra ${unit}s are billed at this contract's own price, pro-rated for the months left.`}>
        {live && (r.active_now ?? []).length > (unit === "user" ? 0 : 1) && (
          <ul className="mb-3 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
            {(r.active_now ?? []).map((c) => <li key={c.school_id} className="flex justify-between gap-3"><span className="text-cx-text-2">{c.name}</span><span className="tabular-nums text-cx-text">{Number(c.students).toLocaleString("en-IN")}{unit === "user" && ` students, ${Number(c.staff ?? 0).toLocaleString("en-IN")} staff`}</span></li>)}
          </ul>
        )}
        {trueups.length > 0 && (
          <ul className="mb-4 divide-y divide-cx-line rounded-lg border border-cx-line">
            {trueups.map((t) => (
              <li key={t.id} className="px-4 py-3 text-[13.5px]">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-cx-text">Year {t.contract_year}: {t.extra.toLocaleString("en-IN")} extra {unit}s · {t.months_left} of 12 months</span>
                  <span className="tabular-nums text-cx-text">{inr(t.amount)} · <strong>{TU[t.status]}</strong>{t.invoice ? ` · ${t.invoice}` : ""}</span>
                </div>
                <p className="text-[12.5px] text-cx-muted">Counted {t.counted.toLocaleString("en-IN")}; billed for {t.base.toLocaleString("en-IN")}, allowance {t.allowance.toLocaleString("en-IN")}
                  {t.earlier ? `, ${t.earlier.toLocaleString("en-IN")} already trued up` : ""}; {inr(t.pps)} per {unit} per year.
                  {t.told_at ? ` Told ${dmy(t.told_at)} (${t.told_note}).` : ""}{t.waive_reason ? ` Waived: ${t.waive_reason}.` : ""}
                  {t.status === "told" && t.can_issue_on && t.can_issue_on > today ? ` The invoice can be issued from ${dmy(t.can_issue_on)}.` : ""}</p>
                {manage && <TrueupActions id={t.id} status={t.status} canIssue={!!t.can_issue_on && t.can_issue_on <= today} />}
              </li>
            ))}
          </ul>
        )}
        {counts.length > 0 ? (
          <ul className="space-y-1 text-[13px]">
            {counts.slice(0, 6).map((c) => <li key={c.id} className="flex justify-between gap-3"><span className="text-cx-text-2">{dmy(c.on)} · year {c.year} · {c.by}</span><span className="tabular-nums text-cx-text">{c.total.toLocaleString("en-IN")}</span></li>)}
          </ul>
        ) : <p className="text-[13px] text-cx-muted">No count yet. The first is taken on the count date{live ? ", or now with the button" : " after go-live"}.</p>}
        {manage && live && <div className="mt-3"><CountNow id={customer} unit={unit} /></div>}
        <p className="mt-3 text-[12.5px] text-cx-muted">No email goes out yet: tell the customer yourself before a true-up invoice, then record it here.</p>
      </Section>

      {manage && (
        <Section title="Contract terms">
          <ContractForm id={customer} start={k.start_set} allowance={k.allowance_pct} countMd={k.count_md} every={k.count_every} startLocked={schedule.some((p) => p.invoice && !(p.year === 1 && p.period === 1))} />
        </Section>
      )}
    </>
  );
}
