import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, inputBase } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { postInterest, saveInterestSettings, savePartyInterest } from "../depth-actions";

export const metadata = { title: "Interest on late money" };

type Row = { party_id: number; party: string; voucher_id: number; number: string; due_date: string; rate: string; days_open: number; open_amount: string; interest_total: string; charged: string; interest_due: string };
type Sp = { kind?: string; as_on?: string };

export default async function Interest({ searchParams }: { searchParams: Promise<Sp> }) {
  const { db, org, canWrite, isHead } = await requireBooks();
  const sp = await searchParams;
  const kind = sp.kind === "payable" ? "payable" : "receivable";
  const today = todayIST();
  const asOn = sp.as_on && /^\d{4}-\d{2}-\d{2}$/.test(sp.as_on) && sp.as_on <= today ? sp.as_on : today;
  const l = loose(db);
  const [{ data }, { data: st }, { data: parties }] = await Promise.all([
    l.rpc("interest_preview", { p_org: org.id, p_as_on: asOn, p_kind: kind, p_party: null }),
    l.from("settings").select("interest_rate, interest_grace, pdc_mode").eq("org_id", org.id).maybeSingle(),
    l.from("party").select("id, name, kind, interest_rate, interest_grace").eq("org_id", org.id).order("name").limit(2000),
  ]);
  const rows = (data ?? []) as Row[];
  const due = rows.reduce((s, r) => s + Number(r.interest_due), 0);
  const set = (st ?? { interest_rate: 18, interest_grace: 0, pdc_mode: "draft" }) as { interest_rate: string | number; interest_grace: number; pdc_mode: string };
  const tab = (k: string, label: string) => (
    <Link href={`/interest?kind=${k}&as_on=${asOn}`} className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] ${k === kind ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>
  );

  return (
    <div>
      <PageHeader title="Interest on late money" sub="Simple interest from the due date, after the grace days. Each run charges only the days not charged before." />
      <div className="mb-3 flex gap-1 border-b border-cx-line">{tab("receivable", "Customers owe you")}{tab("payable", "You owe vendors")}</div>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="kind" value={kind} />
        <label htmlFor="as_on" className="text-[13px] text-cx-muted">Interest up to</label>
        <input id="as_on" name="as_on" type="date" max={today} defaultValue={asOn} className={`${inputBase} w-auto`} />
        <button className={btnGhost}>Show</button>
        <Link href={`/reports?r=int&to=${asOn}`} className="text-[13px] text-cx-link hover:underline">As a report</Link>
      </form>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: kind === "receivable" ? "Customer" : "Supplier" }, { label: "Document" }, { label: "Due" }, { label: "Days", right: true }, { label: "Still open", right: true }, { label: "Interest to date", right: true }, { label: "Charged", right: true }, { label: "Due now", right: true }]}>
              {rows.map((r) => (
                <tr key={r.voucher_id}>
                  <td className={td}><span className="text-cx-text">{r.party}</span><div className="text-[12px] text-cx-muted">{Number(r.rate)}% a year</div></td>
                  <td className={td}><Link href={`/v/${r.voucher_id}?back=${encodeURIComponent(`/interest?kind=${kind}&as_on=${asOn}`)}`} className={linkCls}>{r.number}</Link></td>
                  <td className={td}>{fmtDate(r.due_date)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.days_open}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.open_amount)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.interest_total)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.charged, true)}</td>
                  <td className={`${td} text-right font-medium tabular-nums text-cx-text`}>{amt(r.interest_due, true)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No overdue {kind === "receivable" ? "invoices" : "bills"} carry interest as on this date.</Empty>}
          {rows.length > 0 && canWrite && due > 0 && (
            <div className="border-t border-cx-line p-4">
              <ActionForm action={postInterest} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="as_on" value={asOn} /><input type="hidden" name="kind" value={kind} />
                <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="post" value="1" className="h-4 w-4 accent-cx-text" /> Post the notes now (otherwise they stay drafts to check)</label>
                <Submit className={btnPrimary} pending="Making notes">Make interest notes ({amt(due)})</Submit>
              </ActionForm>
              <p className="mt-2 text-[12px] text-cx-faint">One note per {kind === "receivable" ? "customer: an invoice for the interest, credited to Interest income" : "vendor: a bill for the interest, debited to Interest and finance charges"}. Add GST on the draft if your accountant says it applies.</p>
            </div>
          )}
        </Section>
        <div className="space-y-4">
          {isHead && (
            <Section title="Default rate">
              <ActionForm action={saveInterestSettings} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="rate" className={labelCls}>Per year, %</label><input id="rate" name="rate" type="number" step="0.01" min="0" max="100" defaultValue={Number(set.interest_rate)} className={inputCls} /></div>
                  <div><label htmlFor="grace" className={labelCls}>Grace days</label><input id="grace" name="grace" type="number" min="0" max="365" defaultValue={set.interest_grace} className={inputCls} /></div>
                </div>
                <div>
                  <label htmlFor="pdc_mode" className={labelCls}>Cheques for a later date on their date</label>
                  <select required id="pdc_mode" name="pdc_mode" defaultValue={set.pdc_mode} className={inputCls}><option value="draft">Make a draft receipt or payment</option><option value="post">Post it (a payment needing approval stays a draft)</option></select>
                </div>
                <Submit className={btnPrimary}>Save</Submit>
              </ActionForm>
            </Section>
          )}
          {canWrite && (
            <Section title="Rate for one person or company" desc="Leave empty to use the default.">
              <ActionForm action={savePartyInterest} reset className="space-y-3">
                <select required name="party_id" aria-label="Customer or supplier" defaultValue="" className={inputCls}>
                  <option value="">Choose</option>
                  {((parties ?? []) as { id: number; name: string; interest_rate: string | null; interest_grace: number | null }[]).map((p) => <option key={p.id} value={p.id}>{p.name}{p.interest_rate != null ? ` (${Number(p.interest_rate)}%)` : ""}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <input name="rate" type="number" step="0.01" min="0" max="100" placeholder="% a year" aria-label="Rate" className={inputCls} />
                  <input name="grace" type="number" min="0" max="365" placeholder="Grace days" aria-label="Grace days" className={inputCls} />
                </div>
                <Submit className={btnGhost}>Save for this party</Submit>
              </ActionForm>
              <p className="mt-2 text-[12px] text-cx-faint">A rate of 0 means no interest is charged to that party.</p>
            </Section>
          )}
        </div>
      </div>
      <p className="mt-3 text-[12px] text-cx-faint">Default {Number(set.interest_rate)}% a year with {set.interest_grace} grace day{set.interest_grace === 1 ? "" : "s"}. Interest runs from the due date once the grace days are over, on what is open on each day; no interest is charged on interest.</p>
    </div>
  );
}
