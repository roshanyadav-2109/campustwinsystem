/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { purCtx, PUR_TABS, num } from "@/lib/purchase/data";
import { buildReport, REPORTS } from "@/lib/purchase/reports";
import { SectionTabs, money } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, btnGhost } from "@/components/ui";

export const metadata = { title: "Purchase reports" };

export default async function Reports({ searchParams }: { searchParams: Promise<{ r?: string; from?: string; to?: string; item?: string }> }) {
  const sp = await searchParams;
  const { ldb, access } = await purCtx();
  if (!access.reader) return (<><PageHeader title="Reports" /><Section><Empty>Reports are for the store desk, the principal, finance and Management.</Empty></Section></>);
  const what = sp.r && REPORTS[sp.r] ? sp.r : "dept";
  const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const item = sp.item && /^\d+$/.test(sp.item) ? Number(sp.item) : null;
  const [rep, items] = await Promise.all([buildReport(ldb, what, { from: day(sp.from), to: day(sp.to), item }), ldb.rpc("pur_item_list")]);
  const qs = new URLSearchParams({ r: what, ...(day(sp.from) ? { from: day(sp.from)! } : {}), ...(day(sp.to) ? { to: day(sp.to)! } : {}), ...(item ? { item: String(item) } : {}) }).toString();
  const isMoney = (c: string) => ["Amount", "GST", "Total", "Estimate", "Order total", "Billed", "Paid", "Unpaid"].includes(c);
  return (
    <>
      <PageHeader title="Reports" sub="Spend, pending approvals, open orders, unpaid vendor bills and the stock ledger. Each one downloads as a spreadsheet file.">
        {rep && rep.rows.length > 0 && <Link href={`/inventory/reports/csv?${qs}`} className={btnGhost}>Download CSV</Link>}
      </PageHeader>
      <SectionTabs items={PUR_TABS} at="/inventory/reports" qs="" />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {Object.entries(REPORTS).map(([k, label]) => (
          <Link key={k} href={`/inventory/reports?r=${k}`} className={`rounded-md border px-2.5 py-1 text-[13px] ${k === what ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{label}</Link>
        ))}
      </div>
      {["dept", "vendor", "category"].includes(what) && (
        <form method="get" className="mb-3 flex flex-wrap items-end gap-2"><input type="hidden" name="r" value={what} />
          <input type="date" name="from" defaultValue={sp.from ?? ""} aria-label="From" className={`${inputCls} !w-40`} /><input type="date" name="to" defaultValue={sp.to ?? ""} aria-label="To" className={`${inputCls} !w-40`} />
          <button className={btnGhost}>Show</button></form>
      )}
      {what === "ledger" && (
        <form method="get" className="mb-3 flex flex-wrap items-end gap-2"><input type="hidden" name="r" value="ledger" />
          <select name="item" defaultValue={item ?? ""} aria-label="Item" className={`${inputCls} !w-64`}><option value="">Choose an item</option>{((items.data ?? []) as any[]).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <button className={btnGhost}>Show</button></form>
      )}
      <Section flush>
        {!rep || !rep.rows.length ? <Empty>{what === "ledger" && !item ? "Choose an item." : "Nothing to show."}</Empty> : (
          <Table head={rep.cols.map((c, i) => ({ label: c, right: typeof rep.rows[0][i] === "number" }))}>
            {rep.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`${td} ${typeof c === "number" ? "text-right tabular-nums" : ""}`}>{typeof c === "number" && isMoney(rep.cols[j]) ? money(c) : typeof c === "number" ? num(c) : c}</td>)}</tr>)}
          </Table>
        )}
      </Section>
    </>
  );
}
