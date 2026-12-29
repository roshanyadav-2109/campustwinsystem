import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Status, Kpi, kpiStrip, btnPrimary, btnGhost, inputBase, td, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { importGstr2b, rematchGstr2b } from "./actions";

export const metadata = { title: "Check GST on bills (GSTR-2B)" };
type Row = { id: number; ctin: string; supplier: string | null; inum: string; idt: string | null; txval: number; igst: number; cgst: number; sgst: number; cess: number; itc_avail: string | null; status: "matched" | "mismatch" | "missing_in_books"; voucher_id: number | null; diff: { books_taxable: number; portal_taxable: number; books_tax: number; portal_tax: number } | null };
const mm = (p: string) => `${p.slice(0, 2)}/${p.slice(2)}`;

// Purchase reconciliation: the supplier invoices on the GST portal (GSTR-2B) against the bills in the books, and the input tax credit that follows.
export default async function Reconcile({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams, l = loose(db);
  const { data: imps } = await l.from("gstr2b_import").select("id, period, file_name, rows, created_at").eq("org_id", org.id).order("period", { ascending: false }).limit(24);
  const list = (imps ?? []) as { id: number; period: string; file_name: string | null; rows: number; created_at: string }[];
  const pick = list.find((x) => x.period === sp.p) ?? list[0];
  let rows: Row[] = [];
  let only: { voucher_id: number; number: string | null; date: string; reference: string | null; party: string | null; gstin: string | null; subtotal: number; tax_total: number }[] = [];
  if (pick) {
    const [r, o] = await Promise.all([
      l.from("gstr2b_row").select("id, ctin, supplier, inum, idt, txval, igst, cgst, sgst, cess, itc_avail, status, voucher_id, diff").eq("import_id", pick.id).order("status").order("ctin").limit(3000),
      l.rpc("gstr2b_books_only", { p_import: pick.id }),
    ]);
    rows = (r.data ?? []) as Row[]; only = o.data ?? [];
  }
  const tax = (r: Row) => Number(r.igst) + Number(r.cgst) + Number(r.sgst) + Number(r.cess);
  const sum = (f: (r: Row) => boolean) => Math.round(rows.filter(f).reduce((s, r) => s + tax(r), 0) * 100) / 100;
  const eligible = sum((r) => r.status === "matched" && r.itc_avail === "Y");
  const hold = sum((r) => r.status === "mismatch" && r.itc_avail === "Y");
  const notBooked = sum((r) => r.status === "missing_in_books" && r.itc_avail === "Y");
  const notAvail = sum((r) => r.itc_avail === "N");
  const atRisk = Math.round(only.reduce((s, b) => s + Number(b.tax_total), 0) * 100) / 100;
  return (
    <div>
      <PageHeader title="Check GST on bills (GSTR-2B)" sub="Supplier invoices on the GST portal against your purchase bills" />
      {canWrite && (
        <Section title="Load a month" desc="On the GST portal open Returns, GSTR-2B, Download, and choose the JSON file. Loading a month again replaces the earlier upload. Nothing is sent to the portal.">
          <ActionForm action={importGstr2b} className="flex flex-wrap items-center gap-2">
            <input type="file" name="file" accept=".json,application/json" required className={inputBase} aria-label="GSTR-2B JSON file" />
            <Submit className={btnPrimary} pending="Reading">Load and match</Submit>
          </ActionForm>
        </Section>
      )}
      {!pick ? <Empty>No GSTR-2B loaded yet.</Empty> : (
        <>
          <p className="no-print mb-3 mt-4 flex flex-wrap items-center gap-3 text-[13px]">
            {list.map((x) => <Link key={x.id} href={`/gst/reconcile?p=${x.period}`} className={x.id === pick.id ? "font-medium underline" : linkCls}>{mm(x.period)}</Link>)}
            {canWrite && <ActionForm action={rematchGstr2b} className="inline"><input type="hidden" name="id" value={pick.id} /><Submit className={btnGhost} pending="Matching">Match again</Submit></ActionForm>}
          </p>
          <div className={kpiStrip}>
            <Kpi label="Credit that can be claimed" value={amt(eligible)} sub="Matched to a bill, marked eligible" />
            <Kpi label="On hold: amounts differ" value={amt(hold)} sub={`${rows.filter((r) => r.status === "mismatch").length} invoices`} />
            <Kpi label="On the portal, not in your books" value={amt(notBooked)} sub="Book the bill before claiming" />
            <Kpi label="In your books, not on the portal" value={amt(atRisk)} sub={`${only.length} bills: ask the supplier to file`} />
          </div>
          {notAvail > 0 && <p className="mt-2 text-[13px] text-cx-text-2">The portal marks {amt(notAvail)} of credit as not available.</p>}
          <Section title={`Month ${mm(pick.period)}, ${pick.rows} invoices on the portal`} flush>
            {rows.length === 0 ? <Empty>No invoices in the file.</Empty> : (
              <table className="w-full text-[13.5px]">
                <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted">
                  <th className="px-3 py-2.5 pl-5 font-medium">Supplier</th><th className="px-3 py-2.5 font-medium">Invoice</th><th className="px-3 py-2.5 text-right font-medium">Taxable</th>
                  <th className="px-3 py-2.5 text-right font-medium">Tax</th><th className="px-3 py-2.5 font-medium">Credit</th><th className="px-3 py-2.5 pr-5 font-medium">Result</th>
                </tr></thead>
                <tbody className="divide-y divide-cx-line">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className={td}>{r.supplier ?? r.ctin}<span className="block text-[12px] text-cx-muted">{r.ctin}</span></td>
                      <td className={td}>{r.inum}{r.idt ? <span className="block text-[12px] text-cx-muted">{fmtDate(r.idt)}</span> : null}</td>
                      <td className={`${td} text-right tabular-nums`}>{amt(r.txval)}</td><td className={`${td} text-right tabular-nums`}>{amt(tax(r))}</td>
                      <td className={td}>{r.itc_avail === "Y" ? "Available" : r.itc_avail === "N" ? "Not available" : ""}</td>
                      <td className={`${td} pr-5`}>
                        {r.status === "matched" && <Status tone="ok">Matched</Status>}
                        {r.status === "mismatch" && <><Status tone="warn">Differs</Status>{r.diff && <span className="mt-0.5 block text-[12px] text-cx-muted">Books: taxable {amt(r.diff.books_taxable)}, tax {amt(r.diff.books_tax)}</span>}</>}
                        {r.status === "missing_in_books" && <Status tone="bad">Not in books</Status>}
                        {r.voucher_id && <Link href={`/v/${r.voucher_id}`} className={`ml-2 text-[12.5px] ${linkCls}`}>Bill</Link>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
          {only.length > 0 && (
            <Section title="In your books but not on the portal" desc="Recorded bills with tax dated in this month that the supplier has not reported, or whose invoice number differs. Credit on these is at risk until the supplier files." flush>
              <table className="w-full text-[13.5px]"><tbody className="divide-y divide-cx-line">
                {only.map((b) => (
                  <tr key={b.voucher_id}>
                    <td className={td}><Link href={`/v/${b.voucher_id}`} className={linkCls}>{b.number ?? "Bill"}</Link> <span className="text-cx-muted">{fmtDate(b.date)}</span></td>
                    <td className={td}>{b.party ?? ""}{b.gstin ? <span className="block text-[12px] text-cx-muted">{b.gstin}</span> : null}</td>
                    <td className={td}>{b.reference ?? <span className="text-cx-muted">no supplier invoice number</span>}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(b.tax_total)}</td>
                  </tr>
                ))}
              </tbody></table>
            </Section>
          )}
          <p className="mt-2 text-[12px] text-cx-faint">A bill is matched on the supplier&apos;s GSTIN and the supplier invoice number you typed in the bill&apos;s reference, then the taxable value and tax are compared within one rupee. Credit eligibility on the portal is the supplier&apos;s view; your own rules (blocked credit, reverse charge) still apply.</p>
        </>
      )}
    </div>
  );
}
