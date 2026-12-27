/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { storeScope, MOVE_KIND } from "@/lib/inventory/data";
import { UnitSwitch, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Kpi, btnGhost, Status } from "@/components/ui";
import { Bars, Card } from "@/components/charts";
import { fmtTime } from "@/lib/format";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Stores" };

// Stores overview: the chosen store's numbers, what needs reordering and the latest movements.
export default async function StoresHome({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await storeScope(await searchParams);
  if (!s.store) return (<><PageHeader title="Stores" /><Section><Empty>No store yet. Ask the office to add you under Units.</Empty></Section></>);
  const [sum, low, moves] = await Promise.all([
    s.ldb.rpc("ops_inv_summary", { p_store: s.store.id }),
    s.ldb.rpc("ops_inv_reorder", { p_store: s.store.id }),
    withPeople(s.ldb, s.ldb.schema("ops").from("inventory_move").select("id, kind, qty, person, dept, note, at, by_staff, item:inventory_item!item_id(name, unit)").eq("store_unit_id", s.store.id).order("at", { ascending: false }).limit(15), [staffLink("by_staff", "by")]),
  ]);
  const k = (sum.data ?? {}) as Record<string, number>;
  const lows = (low.data ?? []) as any[];
  return (
    <>
      <PageHeader title="Stores" />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory" label="Store" />
      <div className="mb-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Items" href={`/inventory/items${s.qs}`}>
          <Bars label="Items" max={Math.max(1, k.items ?? 0)} rows={[{ label: "All items", v: k.items ?? 0 }, { label: "At or below minimum", v: k.low ?? 0, late: true }, { label: "Out of stock", v: k.out_of_stock ?? 0, late: true }]} />
        </Card>
        <Card title="Purchase requests" href="/inventory/requests">
          <Bars label="Purchase requests" rows={[{ label: "To approve", v: k.requests_waiting ?? 0 }, { label: "Approved or on order", v: Math.max(0, (k.requests_open ?? 0) - (k.requests_waiting ?? 0)) }]} />
        </Card>
        <Kpi label="Stock entries today" value={k.moves_today ?? 0} href={`/inventory/moves${s.qs}`} />
      </div>
      <Section flush title="To reorder" right={s.canAct ? <Link href={`/inventory/requests${s.qs}`} className={btnGhost}>Purchase requests</Link> : undefined}>
        {!lows.length ? <Empty>Nothing to reorder.</Empty> : (
          <Table head={[{ label: "Item" }, { label: "In stock", right: true }, { label: "Minimum", right: true }, { label: "Usual order", right: true }, { label: "" }]}>
            {lows.map((i) => (
              <tr key={i.item_id}>
                <td className={td}><span className="font-medium text-cx-text">{i.name}</span></td>
                <td className={`${td} tabular-nums`}>{Number(i.stock) === 0 ? <Status tone="bad">0 {i.unit}</Status> : `${qty(i.stock)} ${i.unit}`}</td>
                <td className={`${td} tabular-nums`}>{qty(i.min_stock)}</td>
                <td className={`${td} tabular-nums`}>{Number(i.reorder_qty) ? qty(i.reorder_qty) : "n/a"}</td>
                <td className={td}>{i.open_request ? <span className="text-[12.5px] text-cx-muted">request #{i.open_request} open</span>
                  : s.canAct ? <Link className={btnGhost} href={`/inventory/requests${s.qs}&item=${i.item_id}`}>Ask to buy</Link> : null}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <div className="mt-8">
        <Section flush title="Latest movements" right={<Link href={`/inventory/moves${s.qs}`} className={btnGhost}>All</Link>}>
          {!(moves.data ?? []).length ? <Empty>No movements yet.</Empty> : (
            <Table head={[{ label: "When" }, { label: "Item" }, { label: "What" }, { label: "Quantity", right: true }, { label: "To / from" }, { label: "By" }]}>
              {(moves.data as any[]).map((m) => (
                <tr key={m.id}>
                  <td className={td}>{new Date(m.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(m.at)}</td>
                  <td className={td}>{m.item?.name}</td><td className={td}>{MOVE_KIND[m.kind] ?? m.kind}</td>
                  <td className={`${td} tabular-nums`}>{qty(m.qty)} {m.item?.unit}</td>
                  <td className={td}>{[m.dept, m.person].filter(Boolean).join(", ") || m.note || "n/a"}</td>
                  <td className={td}>{m.by?.full_name ?? ""}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
