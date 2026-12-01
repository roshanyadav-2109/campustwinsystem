import Link from "next/link";
import { messScope, monthLabel, monthStart, nextMonth, prevMonth } from "@/lib/mess/data";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { issueStock } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess stock" };

type Item = { item_id: number; name: string; unit: string; stock: number; category: string | null; store_name: string };
type Issue = { id: number; on_date: string; item: string; unit: string; qty: number; note: string | null; by_name: string | null };

// Provisions taken from the store for the mess: each entry is also an "issued" movement in the store's stock book.
// Only stores linked to this mess (or that the person works in) are offered (0420).
export default async function Stock({ searchParams }: { searchParams: Promise<{ m?: string; month?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Stock" /><NoMess /></>;
  const month = sp.month && /^\d{4}-\d{2}-01$/.test(sp.month) ? sp.month : monthStart(todayIST());
  const [{ data }, { data: it }] = await Promise.all([
    s.ldb.rpc("ops_mess_stock", { p_mess: s.mess.unit_id, p_month: month }),
    s.canAct ? s.ldb.rpc("opsg_draw_items", { p_for: s.mess.unit_id }) : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as Issue[];
  const items = (it ?? []) as Item[];
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(`${r.item} (${r.unit})`, (totals.get(`${r.item} (${r.unit})`) ?? 0) + Number(r.qty));
  return (
    <>
      <PageHeader title="Stock" sub={`${monthLabel(month)}: what the mess took from the store.`}>
        <Link href={`/mess/stock${s.qs}&month=${prevMonth(month)}`} className={btnGhost}>Previous month</Link>
        <Link href={`/mess/stock${s.qs}&month=${nextMonth(month)}`} className={btnGhost}>Next month</Link>
      </PageHeader>
      <MessFrame s={s} at="/stock" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section flush>
            {rows.length ? (
              <Table head={[{ label: "Day" }, { label: "Item" }, { label: "Quantity", right: true }, { label: "Note" }, { label: "By" }]}>
                {rows.map((r) => (
                  <tr key={r.id}><td className={`${td} whitespace-nowrap`}>{fmtDate(r.on_date)}</td><td className={td}>{r.item}</td>
                    <td className={`${td} text-right tabular-nums`}>{Number(r.qty)} {r.unit}</td><td className={td}>{r.note}</td><td className={`${td} text-[12.5px]`}>{r.by_name}</td></tr>
                ))}
              </Table>
            ) : <Empty>Nothing taken this month.</Empty>}
          </Section>
          {totals.size > 0 && (
            <Section title="Month total">
              <ul className="grid gap-1 text-[13px] sm:grid-cols-2">{[...totals].map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span>{k}</span><span className="tabular-nums">{v}</span></li>)}</ul>
            </Section>
          )}
        </div>
        {s.canAct && (
          <Section title="Take from the store">
            {items.length ? (
              <ActionForm action={issueStock} className="space-y-3" reset>
                <Hidden name="mess" value={s.mess.unit_id} />
                <div><label className={labelCls} htmlFor="item">Item</label>
                  <select id="item" name="item" className={inputCls} required>{items.map((i) => <option key={i.item_id} value={i.item_id}>{i.name}{i.category ? ` · ${i.category}` : ""} ({Number(i.stock)} {i.unit} in {i.store_name})</option>)}</select></div>
                <div><label className={labelCls} htmlFor="qty">Quantity</label><input id="qty" name="qty" type="number" min={0.01} step="0.01" required className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="note">Note (optional)</label><input id="note" name="note" maxLength={200} className={inputCls} /></div>
                <Submit className={`${btnPrimary} w-full`} pending="Saving">Take from stock</Submit>
              </ActionForm>
            ) : <p className="text-[13px] text-cx-muted">No store this mess draws from has items yet. The stores head links stores to the mess (Units, then the store).</p>}
          </Section>
        )}
      </div>
    </>
  );
}
