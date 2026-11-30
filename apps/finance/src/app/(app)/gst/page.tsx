import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt } from "@/lib/format";
import { periodChoices, periodLabel, validPeriod, taxProfile } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip, inputBase, btnGhost, btnQuiet, labelCls, inputCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveGstAdjustment, deleteGstAdjustment } from "@/app/(app)/tax-actions";

export const metadata = { title: "GST returns" };

const KINDS: [string, string][] = [
  ["itc_reversal_rule", "Input credit reversed under the rules (4B1)"], ["itc_reversal_other", "Input credit reversed, other (4B2)"],
  ["itc_ineligible_rule", "Ineligible credit, rules (4D1)"], ["itc_ineligible_other", "Ineligible credit, other (4D2)"],
  ["interest", "Interest (5.1)"], ["late_fee", "Late fee (5.1)"],
];

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const ctx = await requireBooks();
  const { db, org, canWrite } = ctx;
  const { current, list } = periodChoices();
  const sp = await searchParams;
  const period = validPeriod(sp.period) ? sp.period : current;
  const l = loose(db);
  const [sum, led, adj, prof] = await Promise.all([
    l.rpc("gstr1_summary", { p_org: org.id, p_period: period }),
    l.rpc("gst_ledger_check", { p_org: org.id, p_period: period }),
    l.from("gst_adjustment").select("id, kind, igst, cgst, sgst, cess, note").eq("org_id", org.id).eq("period", period).order("id"),
    taxProfile(ctx),
  ]);
  const rows = (sum.data ?? []) as { section: string; docs: number; taxable: number; igst: number; cgst: number; sgst: number }[];
  const ledger = (led.data ?? []) as { side: string; igst: number; cgst: number; sgst: number }[];
  const out = ledger.find((x) => x.side === "output"), inn = ledger.find((x) => x.side === "input");
  const sumTax = (r?: { igst: number; cgst: number; sgst: number }) => Number(r?.igst ?? 0) + Number(r?.cgst ?? 0) + Number(r?.sgst ?? 0);
  return (
    <div>
      <PageHeader title="GST returns" sub="Figures from your posted invoices, bills and notes, ready for you or your CA to upload. Eternity does not file returns.">
        <form className="flex items-center gap-2">
          <label htmlFor="period" className="sr-only">Month</label>
          <select id="period" name="period" defaultValue={period} className={`${inputBase} w-auto`}>{list.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      {!prof && !rows.length && !sumTax(out) && !sumTax(inn) && <p className="mb-3 rounded-md border border-cx-line bg-cx-raised px-4 py-2.5 text-[13px] text-cx-text-2">Tax is not set up yet. Open GST settings to set it up.</p>}
      <div className={kpiStrip}>
        <Kpi label="Output tax in the ledger" value={`₹${amt(sumTax(out))}`} sub={periodLabel(period)} />
        <Kpi label="Input credit in the ledger" value={`₹${amt(-sumTax(inn))}`} sub="GST paid on purchases, after credit that is not claimed" />
        <Kpi label="Tax in GSTR-1 below" value={`₹${amt(rows.filter((r) => !r.section.startsWith("Nil")).reduce((s, r) => s + Number(r.igst) + Number(r.cgst) + Number(r.sgst), 0))}`} sub="should equal output tax, less reverse charge" />
      </div>
      <Section title="GSTR-1 sections" desc="Outward supplies of the month. Exempt fees appear only in the last row, never in taxable value."
        right={<><a className={btnGhost} href={`/api/tax/gstr1/${period}`}>Download GSTR-1 JSON</a><a className={btnGhost} href={`/api/tax/gstr3b/${period}`}>Download GSTR-3B JSON</a></>} flush>
        {rows.length ? (
          <Table head={[{ label: "Section" }, { label: "Documents", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}>
            {rows.map((r) => (
              <tr key={r.section}>
                <td className={td}>{r.section}</td><td className={`${td} text-right tabular-nums`}>{r.docs}</td><td className={`${td} text-right tabular-nums`}>{amt(r.taxable)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.igst, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.cgst, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.sgst, true)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No invoices or notes in this month.</Empty>}
      </Section>
      <p className="mt-2 text-[12.5px] text-cx-muted">
        The JSON files follow the portal&apos;s offline format as far as it is published. Check them in the GST offline tool before uploading: the field layout has not been verified against the portal.
        Educational institutions&apos; services to students are exempt (Notification 12/2017-Central Tax (Rate), entry 66): fee lines are marked exempt, reported in GSTR-3B 3.1(c) and GSTR-1 table 8, and no input credit is taken on their costs. A CA should confirm this for your institution.
      </p>

      <div className="mt-6">
        <Section title="Other amounts in GSTR-3B" desc="Input credit reversals, ineligible credit, interest and late fee that are not on any voucher. They go into the 3B file.">
          {(adj.data ?? []).length > 0 && (
            <Table head={[{ label: "What" }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }, { label: "Cess", right: true }, { label: "" }]}>
              {(adj.data ?? []).map((a: { id: number; kind: string; igst: number; cgst: number; sgst: number; cess: number; note: string | null }) => (
                <tr key={a.id}>
                  <td className={td}>{KINDS.find(([k]) => k === a.kind)?.[1]}{a.note && <span className="ml-2 text-cx-muted">{a.note}</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(a.igst)}</td><td className={`${td} text-right tabular-nums`}>{amt(a.cgst)}</td><td className={`${td} text-right tabular-nums`}>{amt(a.sgst)}</td><td className={`${td} text-right tabular-nums`}>{amt(a.cess)}</td>
                  <td className={`${td} text-right`}>{canWrite && <ActionForm action={deleteGstAdjustment}><input type="hidden" name="id" value={a.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}</td>
                </tr>
              ))}
            </Table>
          )}
          {canWrite && (
            <ActionForm action={saveGstAdjustment} className="mt-3 grid gap-3 sm:grid-cols-6" reset>
              <input type="hidden" name="period" value={period} />
              <div className="sm:col-span-2"><label htmlFor="kind" className={labelCls}>What</label><select id="kind" name="kind" className={inputCls}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
              {["igst", "cgst", "sgst", "cess"].map((k) => <div key={k}><label htmlFor={k} className={labelCls}>{k.toUpperCase()}</label><input id={k} name={k} inputMode="decimal" defaultValue="0" className={`${inputCls} text-right tabular-nums`} /></div>)}
              <div className="sm:col-span-5"><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={300} className={inputCls} /></div>
              <div className="flex items-end"><Submit className={btnPrimary}>Add</Submit></div>
            </ActionForm>
          )}
        </Section>
      </div>
    </div>
  );
}
