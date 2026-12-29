import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, inputBase } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { revalue, saveFxRate } from "../depth-actions";

export const metadata = { title: "Other currencies" };

type R = { voucher_id: number; number: string; kind: string; party: string; currency: string; rate: string; fc_total: string; fc_open: string; inr_open: string; closing_rate: string | null; unrealised: string | null };

export default async function Forex({ searchParams }: { searchParams: Promise<{ as_on?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const today = todayIST();
  const asOn = sp.as_on && /^\d{4}-\d{2}-\d{2}$/.test(sp.as_on) && sp.as_on <= today ? sp.as_on : today;
  const l = loose(db);
  const [{ data }, { data: rates }] = await Promise.all([
    l.rpc("rpt_forex_open", { p_org: org.id, p_as_on: asOn, p_kind: null }),
    l.from("fx_rate").select("id, currency, on_date, rate").eq("org_id", org.id).order("on_date", { ascending: false }).limit(60),
  ]);
  const rows = (data ?? []) as R[];
  const currencies = [...new Set(rows.map((r) => r.currency))];
  const latest = new Map<string, string>();
  for (const r of rates ?? []) { const x = r as { currency: string; on_date: string; rate: string }; if (x.on_date <= asOn && !latest.has(x.currency)) latest.set(x.currency, String(Number(x.rate))); }
  const net = rows.reduce((s, r) => s + Number(r.unrealised ?? 0), 0);
  const back = encodeURIComponent(`/forex?as_on=${asOn}`);

  return (
    <div>
      <PageHeader title="Other currencies" sub="Invoices, bills, receipts and payments can be in another currency. The books carry rupees; this shows what is still owed in the other currency and revalues it at a period end.">
        <Link href={`/reports?r=fx&to=${asOn}`} className={btnGhost}>Report</Link>
      </PageHeader>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="as_on" className="text-[13px] text-cx-muted">As on</label>
        <input id="as_on" name="as_on" type="date" max={today} defaultValue={asOn} className={`${inputBase} w-auto`} />
        <button className={btnGhost}>Show</button>
      </form>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Section flush>
            {rows.length ? (
              <Table head={[{ label: "Document" }, { label: "Person or company" }, { label: "Open", right: true }, { label: "Rate then", right: true }, { label: "Rupees carried", right: true }, { label: "Closing rate", right: true }, { label: "Gain or loss", right: true }]}>
                {rows.map((r) => (
                  <tr key={r.voucher_id}>
                    <td className={td}><Link href={`/v/${r.voucher_id}?back=${back}`} className={linkCls}>{r.number}</Link></td>
                    <td className={td}>{r.party}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.currency} {amt(r.fc_open)}</td>
                    <td className={`${td} text-right tabular-nums`}>{Number(r.rate)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(r.inr_open)}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.closing_rate == null ? "No rate" : Number(r.closing_rate)}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.unrealised == null ? "" : amt(r.unrealised, true)}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Nothing is outstanding in a foreign currency as on this date.</Empty>}
          </Section>
          {canWrite && rows.length > 0 && (
            <Section title="Update to today's rate" desc={`Net ${net >= 0 ? "gain" : "loss"} of ${amt(Math.abs(net))} as on ${fmtDate(asOn)}. It is a journal to the exchange gain or loss account that reverses itself the next day, so invoices keep their own rate.`}>
              <ActionForm action={revalue} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="as_on" value={asOn} />
                {currencies.map((c) => (
                  <div key={c}><label htmlFor={`rate_${c}`} className={labelCls}>{c} closing rate</label><input id={`rate_${c}`} name={`rate_${c}`} type="number" step="0.000001" min="0" required defaultValue={latest.get(c) ?? ""} className={`${inputCls} !w-32`} /></div>
                ))}
                <label className="flex items-center gap-1.5 pb-2 text-[13px] text-cx-text-2"><input type="checkbox" name="post" value="1" className="h-4 w-4 accent-cx-text" /> Post it now</label>
                <Submit className={btnPrimary} pending="Working">Make the adjustment</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
        <div className="space-y-4">
          {canWrite && (
            <Section title="Exchange rates" desc="Rupees for one unit. The latest rate on or before a date is used for revaluation.">
              <ActionForm action={saveFxRate} reset className="space-y-3">
                <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-3">
                  <div><label htmlFor="currency" className={labelCls}>Currency</label><input id="currency" name="currency" required maxLength={3} placeholder="USD" className={`${inputCls} uppercase`} /></div>
                  <div><label htmlFor="rate" className={labelCls}>Rate</label><input id="rate" name="rate" type="number" step="0.000001" min="0" required className={inputCls} /></div>
                </div>
                <div><label htmlFor="on_date" className={labelCls}>On</label><input id="on_date" name="on_date" type="date" defaultValue={today} required className={inputCls} /></div>
                <Submit className={btnPrimary}>Save rate</Submit>
              </ActionForm>
            </Section>
          )}
          {(rates ?? []).length > 0 && (
            <Section title="Recent rates" flush>
              <ul className="divide-y divide-cx-line text-[13.5px]">
                {(rates as { id: number; currency: string; on_date: string; rate: string }[]).slice(0, 12).map((r) => <li key={r.id} className="flex justify-between px-5 py-2"><span>{r.currency} on {fmtDate(r.on_date)}</span><span className="tabular-nums">{Number(r.rate)}</span></li>)}
              </ul>
            </Section>
          )}
          <p className="text-[12px] text-cx-faint">To use a foreign currency, open a draft invoice, bill, receipt or payment and set the currency under Voucher options. Type invoice lines in that currency; a receipt or payment is matched to documents in the same currency, and the gain or loss against the invoice rate is posted when it is saved.</p>
        </div>
      </div>
    </div>
  );
}
