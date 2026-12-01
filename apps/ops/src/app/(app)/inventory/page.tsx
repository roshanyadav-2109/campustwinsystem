/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { storeScope, INV_TABS, MOVE_KIND } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, btnGhost, Status } from "@/components/ui";
import { fmtTime } from "@/lib/format";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Stores" };

// Stores overview: the chosen store's numbers, what needs reordering and the latest movements.
export default async function StoresHome({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await storeScope(await searchParams);
  if (!s.store) return (<><PageHeader title="Stores" /><Section><Empty>No store is assigned to you yet. The office or the stores head adds you to a store under Units.</Empty></Section></>);
  const [sum, low, moves] = await Promise.all([
    s.ldb.rpc("ops_inv_summary", { p_store: s.store.id }),
    s.ldb.rpc("ops_inv_reorder", { p_store: s.store.id }),
    withPeople(s.ldb, s.ldb.schema("ops").from("inventory_move").select("id, kind, qty, person, dept, note, at, by_staff, item:inventory_item!item_id(name, unit)").eq("store_unit_id", s.store.id).order("at", { ascending: false }).limit(15), [staffLink("by_staff", "by")]),
  ]);
  const k = (sum.data ?? {}) as Record<string, number>;
  const lows = (low.data ?? []) as any[];
  return (
    <>
      <PageHeader title="Stores" sub="Stock in each store, issues to departments, purchase requests and stock checks. You see only the stores you work in." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory" qs={s.qs} />
      <div className={kpiStrip}>
        <Kpi label="Items" value={k.items ?? 0} />
        <Kpi label="At or below minimum" value={k.low ?? 0} sub={`${k.out_of_stock ?? 0} out of stock`} />
        <Kpi label="Purchase requests open" value={k.requests_open ?? 0} sub={`${k.requests_waiting ?? 0} waiting for approval`} />
        <Kpi label="Movements today" value={k.moves_today ?? 0} />
      </div>
      <Section flush title="To reorder" desc="Items at or below their minimum." right={s.canAct ? <Link href={`/inventory/requests${s.qs}`} className={btnGhost}>Purchase requests</Link> : undefined}>
        {!lows.length ? <Empty>Nothing below its minimum.</Empty> : (
          <Table head={[{ label: "Item" }, { label: "In stock", right: true }, { label: "Minimum", right: true }, { label: "Usual order", right: true }, { label: "" }]}>
            {lows.map((i) => (
              <tr key={i.item_id}>
                <td className={td}><span className="font-medium text-cx-text">{i.name}</span></td>
                <td className={`${td} text-right tabular-nums`}>{Number(i.stock) === 0 ? <Status tone="bad">0 {i.unit}</Status> : `${qty(i.stock)} ${i.unit}`}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(i.min_stock)}</td>
                <td className={`${td} text-right tabular-nums`}>{Number(i.reorder_qty) ? qty(i.reorder_qty) : "—"}</td>
                <td className={`${td} text-right`}>{i.open_request ? <span className="text-[12.5px] text-cx-muted">request #{i.open_request} open</span>
                  : s.canAct ? <Link className={btnGhost} href={`/inventory/requests${s.qs}&item=${i.item_id}`}>Ask to buy</Link> : null}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <div className="mt-4">
        <Section flush title="Latest movements" right={<Link href={`/inventory/moves${s.qs}`} className={btnGhost}>All</Link>}>
          {!(moves.data ?? []).length ? <Empty>No movements yet.</Empty> : (
            <Table head={[{ label: "When" }, { label: "Item" }, { label: "What" }, { label: "Quantity", right: true }, { label: "To / from" }, { label: "By" }]}>
              {(moves.data as any[]).map((m) => (
                <tr key={m.id}>
                  <td className={td}>{new Date(m.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(m.at)}</td>
                  <td className={td}>{m.item?.name}</td><td className={td}>{MOVE_KIND[m.kind] ?? m.kind}</td>
                  <td className={`${td} text-right tabular-nums`}>{qty(m.qty)} {m.item?.unit}</td>
                  <td className={td}>{[m.dept, m.person].filter(Boolean).join(" · ") || m.note || "—"}</td>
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
