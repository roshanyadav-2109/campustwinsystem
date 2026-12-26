import Link from "next/link";
import { feeCtx, feeEdition, campusCatalog, isDay } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST, fyOf, friendly } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setRefundPolicy } from "../extras-actions";

export const metadata = { title: "Refund policy" };

type Policy = { id: number; campus_school_id: number | null; fy: string; last_admission_date: string; slabs: { upto: number; pct: number }[]; processing_pct: number; processing_cap: number };
type Quote = { withdraw_on: string; fy: string; last_admission_date: string; days_from_last_date: number; percent: number; paid: number; deposits: number; processing_fee: number;
  refund: number; advance: number; bills: { demand_id: number; title: string; paid: number; deposit: number; refund: number }[]; note: string };
const DEFAULT_SLABS = [{ upto: -15, pct: 100 }, { upto: 0, pct: 90 }, { upto: 15, pct: 80 }, { upto: 30, pct: 50 }];
const slabText = (s: { upto: number; pct: number }) => s.upto < 0 ? `${-s.upto}+ days before: ${s.pct}%` : s.upto === 0 ? `up to the last date: ${s.pct}%` : `up to ${s.upto} days after: ${s.pct}%`;

// 0863 (G11): refund on withdrawal for colleges and universities (UGC slabs by default, to be confirmed against the current UGC notice).
// The quote is advice; each refund then goes through Refund on the payer's page (with approval).
export default async function RefundPolicy({ searchParams }: { searchParams: Promise<{ payer?: string; adm?: string; on?: string }> }) {
  const { db, org, caps, readOnly } = await feeCtx("all");
  const sp = await searchParams;
  const ed = await feeEdition(org.id);
  if (!ed.higher_ed) return <div><PageHeader title="Refund policy" /><Section><Empty>Refund policies are for colleges and universities.</Empty></Section></div>;
  const l = loose(db);
  const campuses = (await campusCatalog(org.id)).filter((c) => c.higher_ed);
  const { data: pr } = await l.from("fee_refund_policy").select("id, campus_school_id, fy, last_admission_date, slabs, processing_pct, processing_cap").eq("org_id", org.id).order("fy", { ascending: false }).limit(100);
  const policies = (pr ?? []) as Policy[];
  const campusName = new Map(campuses.map((c) => [c.id, c.name]));
  const fyNow = fyOf(todayIST()).label;
  const years = campuses.length
    ? campuses.flatMap((c) => c.years.slice(0, 3).map((y) => ({ campus: c.id, label: `${campuses.length > 1 ? c.name + ", " : ""}${y.name}`, fy: y.fy })))
    : [0, 1].map((k) => { const y = Number(fyNow.slice(0, 4)) + 1 - k; const fy = `${y}-${String((y + 1) % 100).padStart(2, "0")}`; return { campus: null as number | null, label: fy, fy }; });

  // the quote: a payer (from the payer's page, or by admission number) withdrawing on a day
  let payerId = /^\d+$/.test(sp.payer ?? "") ? Number(sp.payer) : null, quote: Quote | null = null, qErr: string | null = null, payerName = "";
  if (!payerId && sp.adm) {
    const { data } = await l.from("payer").select("id").eq("org_id", org.id).eq("admission_no", sp.adm.trim()).limit(2);
    const rows = (data ?? []) as { id: number }[];
    if (rows.length === 1) payerId = rows[0].id; else qErr = rows.length ? "That admission number is at two campuses; open the student and use the quote link there." : "No student has that admission number.";
  }
  const on = isDay(sp.on) ? sp.on! : todayIST();
  if (payerId) {
    const [{ data: p }, q] = await Promise.all([
      l.from("payer").select("name, admission_no").eq("org_id", org.id).eq("id", payerId).maybeSingle(),
      l.rpc("fee_refund_quote", { p_org: org.id, p_payer: payerId, p_withdraw_on: on }),
    ]);
    payerName = p ? `${p.name} (${p.admission_no})` : "";
    if (q.error) qErr = friendly(q.error.message); else quote = q.data as Quote;
  }

  return (
    <div>
      <PageHeader title="Refund policy" sub="Refund on withdrawal, by the days from the last date of admission" />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Policies" flush>
          {policies.length ? (
            <Table head={[{ label: "Year" }, { label: "Last date of admission" }, { label: "Slabs" }, { label: "Processing fee" }]}>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td className={td}>{p.campus_school_id && campuses.length > 1 ? `${campusName.get(p.campus_school_id) ?? "Campus"}, ` : ""}{p.fy}</td>
                  <td className={td}>{fmtDate(p.last_admission_date)}</td>
                  <td className={td}>{p.slabs.map(slabText).join("; ")}; later 0%</td>
                  <td className={td}>{Number(p.processing_pct)}%, at most {amt(p.processing_cap)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No policy yet. Set one for the year below.</Empty>}
        </Section>
        {caps.approve && !readOnly && (
          <Section title="Set the policy for a year" desc="Days are counted from the last date of admission: negative before it. The fees part is refunded by the slab; refundable deposits in full.">
            <ActionForm action={setRefundPolicy} className="grid gap-3">
              <div><label className={labelCls} htmlFor="rp-y">Year</label>
                {/* "campus|fy": the action reads them apart */}
                <select id="rp-y" name="year_key" className={inputCls} required>
                  {years.map((y) => <option key={`${y.campus}-${y.fy}`} value={`${y.campus ?? ""}|${y.fy}`}>{y.label}</option>)}
                </select></div>
              <div><label className={labelCls} htmlFor="rp-last">Last date of admission</label><input id="rp-last" name="last_date" type="date" className={inputCls} required /></div>
              <div className="grid grid-cols-[120px_120px] gap-2 text-[12.5px] font-medium text-cx-text-2"><span>Days (up to)</span><span>Refund %</span></div>
              {Array.from({ length: 6 }, (_, i) => DEFAULT_SLABS[i] ?? null).map((s, i) => (
                <div key={i} className="grid grid-cols-[120px_120px] gap-2">
                  <input name={`upto_${i}`} defaultValue={s ? String(s.upto) : ""} aria-label={`Slab ${i + 1} days`} className={`${inputCls} tabular-nums`} />
                  <input name={`pct_${i}`} defaultValue={s ? String(s.pct) : ""} aria-label={`Slab ${i + 1} percent`} className={`${inputCls} tabular-nums`} />
                </div>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls} htmlFor="rp-pp">Processing fee %</label><input id="rp-pp" name="processing_pct" defaultValue="5" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="rp-pc">At most</label><input id="rp-pc" name="processing_cap" defaultValue="5000" className={inputCls} /></div>
              </div>
              <div><Submit className={btnPrimary} pending="Saving">Save policy</Submit></div>
            </ActionForm>
          </Section>
        )}
      </div>

      <div className="mt-4">
        <Section title="Refund quote" desc="What the policy gives back to a student withdrawing on a day.">
          <form className="flex flex-wrap items-end gap-2">
            {payerId ? <input type="hidden" name="payer" value={payerId} /> : (
              <div><label className={labelCls} htmlFor="q-adm">Admission number</label><input id="q-adm" name="adm" defaultValue={sp.adm ?? ""} className={`${inputBase} w-44`} /></div>
            )}
            <div><label className={labelCls} htmlFor="q-on">Withdrawing on</label><input id="q-on" name="on" type="date" defaultValue={on} className={`${inputBase} w-40`} /></div>
            <button className={btnGhost}>Quote</button>
          </form>
          {qErr && <p className="mt-3 text-[13px] text-cx-bad">{qErr}</p>}
          {quote && (
            <div className="mt-4">
              <p className="text-[13.5px]">
                <Link href={`/fees/payers/${payerId}`} className={linkCls}>{payerName}</Link>: {quote.days_from_last_date} days from the last date of admission
                ({fmtDate(quote.last_admission_date)}), so {Number(quote.percent)}% of fees paid; refundable deposits in full
                {Number(quote.processing_fee) > 0 ? `, less a processing fee of ${amt(quote.processing_fee)}` : ""}. Refund <b>{amt(quote.refund)}</b>
                {Number(quote.advance) > 0 ? `, and the advance held of ${amt(quote.advance)}` : ""}.
              </p>
              {quote.bills.length > 0 && (
                <div className="mt-3"><Table head={[{ label: "Bill" }, { label: "Paid", right: true }, { label: "Deposit", right: true }, { label: "Refund", right: true }]}>
                  {quote.bills.map((b) => <tr key={b.demand_id}><td className={td}>{b.title}</td><td className={`${td} text-right tabular-nums`}>{amt(b.paid)}</td><td className={`${td} text-right tabular-nums`}>{amt(b.deposit, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(b.refund)}</td></tr>)}
                </Table></div>
              )}
              <p className="mt-2 text-[12.5px] text-cx-muted">{quote.note}</p>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
