import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt, fmtDate } from "@/lib/format";
import { dimensions } from "@/lib/ledger";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Kpi, kpiStrip, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addAsset } from "./actions";

export const metadata = { title: "Things you own" };

type Row = { asset_id: number; tag: string; name: string; class_name: string; location: string | null; in_use_from: string; cost: string; opening_accum: string; dep_period: string; closing_accum: string; wdv: string; status: string; disposed_on: string | null };
type Cls = { id: number; name: string };
type Line = { id: number; description: string; amount: string; voucher: { number: string | null; status: string; kind: string } | null };

export default async function Assets({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const fy = fyOf(/^\d{4}-\d{2}-\d{2}$/.test(sp.fy ?? "") ? sp.fy! : todayIST());
  const l = loose(db);
  const [{ data }, { data: cls }, dims, { data: parties }, { data: lines }] = await Promise.all([
    l.rpc("rpt_asset_register", { p_org: org.id, p_from: fy.start, p_to: fy.end }),
    l.from("asset_class").select("id, name").eq("org_id", org.id).eq("active", true).order("name"),
    dimensions(db, org.id),
    l.from("party").select("id, name").eq("org_id", org.id).eq("active", true).order("name").limit(500),
    l.from("voucher_item").select("id, description, amount, voucher:voucher(number, status, kind)").eq("org_id", org.id).order("id", { ascending: false }).limit(300),
  ]);
  const rows = (data ?? []) as Row[];
  const classes = (cls ?? []) as Cls[];
  const billLines = ((lines ?? []) as Line[]).filter((x) => x.voucher?.kind === "purchase_bill" && x.voucher.status === "posted");
  const tot = (k: keyof Row) => rows.reduce((a, r) => a + Number(r[k]), 0);

  return (
    <div>
      <PageHeader title="Things you own" sub={`Register for ${fy.label}. Accumulated depreciation and written-down value come from what has been posted.`}>
        <a href={`/api/f-report?r=asset_register&from=${fy.start}&to=${fy.end}`} className={btnGhost}>Download CSV</a>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Things you own" value={rows.length} />
        <Kpi label="Cost" value={amt(tot("cost"))} />
        <Kpi label={`Depreciation ${fy.label}`} value={amt(tot("dep_period"))} />
        <Kpi label="Value today" value={amt(tot("wdv"))} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Item" }, { label: "Class" }, { label: "In use from" }, { label: "Cost", right: true }, { label: "Value lost with use", right: true }, { label: "Total so far", right: true }, { label: "Value today", right: true }]}>
              {rows.map((r) => (
                <tr key={r.asset_id} className={r.status === "disposed" ? "text-cx-faint" : ""}>
                  <td className={td}><Link href={`/assets/${r.asset_id}`} className={linkCls}>{r.name}</Link> <span className="text-[12px] text-cx-faint">{r.tag}</span>{r.location && <div className="text-[12px] text-cx-muted">{r.location}</div>}{r.status === "disposed" && <div className="text-[12px]">Disposed {fmtDate(r.disposed_on)}</div>}</td>
                  <td className={td}>{r.class_name}</td><td className={td}>{fmtDate(r.in_use_from)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.cost)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.dep_period)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.closing_accum)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.wdv)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No assets yet. First add the classes under Types and rates, then add each asset.</Empty>}
        </Section>
        {canWrite && (
          <Section title="Add an item you own">
            {classes.length ? (
              <ActionForm action={addAsset} reset className="space-y-3">
                <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
                  <div><label htmlFor="tag" className={labelCls}>Tag</label><input id="tag" name="tag" required maxLength={40} className={inputCls} /></div>
                  <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={160} className={inputCls} /></div>
                </div>
                <div><label htmlFor="class_id" className={labelCls}>Class</label>
                  <select id="class_id" name="class_id" required className={inputCls}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="cost" className={labelCls}>Cost</label><input id="cost" name="cost" required inputMode="decimal" className={inputCls} /></div>
                  <div><label htmlFor="residual" className={labelCls}>Residual value</label><input id="residual" name="residual" inputMode="decimal" placeholder="0" className={inputCls} /></div>
                  <div><label htmlFor="purchase_date" className={labelCls}>Bought on</label><input id="purchase_date" name="purchase_date" type="date" className={inputCls} /></div>
                  <div><label htmlFor="in_use_from" className={labelCls}>Put to use on</label><input id="in_use_from" name="in_use_from" type="date" required className={inputCls} /></div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div><label htmlFor="method" className={labelCls}>Method</label>
                    <select id="method" name="method" defaultValue="" className={inputCls}><option value="">Class default</option><option value="slm">Straight line</option><option value="wdv">Written down</option></select></div>
                  <div><label htmlFor="life_years" className={labelCls}>Life (years)</label><input id="life_years" name="life_years" inputMode="decimal" placeholder="class" className={inputCls} /></div>
                  <div><label htmlFor="book_rate" className={labelCls}>WDV rate %</label><input id="book_rate" name="book_rate" inputMode="decimal" placeholder="class" className={inputCls} /></div>
                </div>
                <div><label htmlFor="opening_accum" className={labelCls}>Value lost with use already in your books</label><input id="opening_accum" name="opening_accum" inputMode="decimal" placeholder="0" className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="location" className={labelCls}>Location</label><input id="location" name="location" maxLength={120} className={inputCls} /></div>
                  <div><label htmlFor="serial_no" className={labelCls}>Serial number</label><input id="serial_no" name="serial_no" maxLength={80} className={inputCls} /></div>
                </div>
                {dims.costCentres.length > 0 && <div><label htmlFor="cost_centre_id" className={labelCls}>Department</label>
                  <select id="cost_centre_id" name="cost_centre_id" defaultValue="" className={inputCls}><option value="">None</option>{dims.costCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
                {dims.funds.length > 0 && <div><label htmlFor="fund_id" className={labelCls}>Fund</label>
                  <select id="fund_id" name="fund_id" defaultValue="" className={inputCls}><option value="">None</option>{dims.funds.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
                <div><label htmlFor="party_id" className={labelCls}>Supplier</label>
                  <select id="party_id" name="party_id" defaultValue="" className={inputCls}><option value="">None</option>{((parties ?? []) as Cls[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
                {billLines.length > 0 && <div><label htmlFor="source_item_id" className={labelCls}>Capitalised from a bill line</label>
                  <select id="source_item_id" name="source_item_id" defaultValue="" className={inputCls}><option value="">Not from a bill</option>
                    {billLines.map((b) => <option key={b.id} value={b.id}>{b.voucher?.number} {b.description.slice(0, 40)} ({amt(b.amount)})</option>)}</select></div>}
                <Submit className={btnPrimary} pending="Adding">Add item</Submit>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">Set up asset classes first.</p>}
          </Section>
        )}
      </div>
    </div>
  );
}
