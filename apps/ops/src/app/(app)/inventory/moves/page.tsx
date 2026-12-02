/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { storeScope, INV_TABS, MOVE_KIND } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import { moveStock } from "../actions";
import { KeepFields } from "@/components/keep-fields";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Stock in and out" };

export default async function Moves({ searchParams }: { searchParams: Promise<{ u?: string; item?: string; kind?: string; dept?: string; person?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await storeScope(sp);
  if (!s.store) return (<><PageHeader title="Stock in and out" /><Section><Empty>No store is assigned to you yet.</Empty></Section></>);
  const itemId = Number(sp.item) || null;
  let mq = s.ldb.schema("ops").from("inventory_move").select("id, kind, qty, person, dept, note, at, to_unit_id, by_staff, item:inventory_item!item_id(id, name, unit)")
    .eq("store_unit_id", s.store.id).order("at", { ascending: false }).limit(300);
  if (itemId) mq = mq.eq("item_id", itemId);
  const [items, moves, targets] = await Promise.all([
    s.ldb.schema("ops").from("inventory_item").select("id, name, unit, stock").eq("store_unit_id", s.store.id).eq("active", true).order("name").limit(2000),
    withPeople(s.ldb, mq, [staffLink("by_staff", "by")]),
    s.canAct ? s.ldb.rpc("ops_inv_targets") : Promise.resolve({ data: [] }),
  ]);
  const list = (items.data ?? []) as any[];
  const rows = (moves.data ?? []) as any[];
  // every receiving unit and store of the campus (store staff see only their own store in the menu)
  const tlist = ((targets.data ?? []) as { id: number; kind: string; name: string }[]);
  const consumers = tlist.filter((u) => u.kind !== "store");
  const unitName = new Map<number, string>([...tlist.map((u) => [Number(u.id), u.name] as [number, string]), ...s.ctx.units.map((u) => [u.id, u.name] as [number, string])]);
  const otherStores = tlist.filter((u) => u.kind === "store" && Number(u.id) !== s.store!.id);
  const filtered = itemId ? list.find((i) => i.id === itemId) : null;
  // "Again" on a movement fills the form with it; suggestions come from the movements already on screen
  const pre = { kind: ["issued", "received", "returned", "transfer", "adjusted"].includes(sp.kind ?? "") ? sp.kind! : "issued", dept: (sp.dept ?? "").slice(0, 80), person: (sp.person ?? "").slice(0, 80), to: Number(sp.to) || "" };
  const uniq = (k: "dept" | "person") => [...new Set(rows.map((m) => (m[k] ?? "").trim()).filter(Boolean))].slice(0, 40);
  const again = (m: any) => `/inventory/moves${s.qs}&${new URLSearchParams({ item: String(m.item?.id ?? ""), kind: m.kind === "adjusted" ? "issued" : m.kind, ...(m.dept ? { dept: m.dept } : {}), ...(m.person ? { person: m.person } : {}), ...(m.to_unit_id ? { to: String(m.to_unit_id) } : {}) })}`;
  return (
    <>
      <PageHeader title="Stock in and out" sub="Receive deliveries, issue to departments, mess, hostels or maintenance, take returns, send to another store." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory/moves" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory/moves" qs={s.qs} />
      {s.canAct && (
        <div className="mb-4">
          <Section title="Record a movement" desc={s.isStoreHead || s.isHead ? "A correction (plus or minus) is for the store head; a stock check does the same for many items at once." : undefined}>
            {!list.length ? <p className="text-[13.5px] text-cx-text-2">Add items to this store first.</p> : (
              <ActionForm action={moveStock} reset className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
                <div className="sm:col-span-2"><label className={labelCls} htmlFor="mv-item">Item</label>
                  <select id="mv-item" name="item" defaultValue={itemId ?? ""} className={inputCls}><option value="">Choose…</option>
                    {list.map((i) => <option key={i.id} value={i.id}>{i.name} ({qty(i.stock)} {i.unit})</option>)}</select></div>
                <div><label className={labelCls} htmlFor="mv-kind">What happened</label>
                  <select id="mv-kind" name="kind" defaultValue={pre.kind} className={inputCls}>
                    <option value="issued">Issued</option><option value="received">Received</option><option value="returned">Returned</option>
                    {otherStores.length > 0 && <option value="transfer">Sent to another store</option>}
                    {(s.isStoreHead || s.isHead) && <option value="adjusted">Correction (+ or −)</option>}
                  </select></div>
                <div><label className={labelCls} htmlFor="mv-qty">Quantity</label><input id="mv-qty" name="qty" inputMode="decimal" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="mv-dept">Department</label><input id="mv-dept" name="dept" maxLength={80} placeholder="Science lab" defaultValue={pre.dept} list="mv-depts" autoComplete="off" className={inputCls} />
                  <datalist id="mv-depts">{uniq("dept").map((x) => <option key={x} value={x} />)}</datalist></div>
                <div><label className={labelCls} htmlFor="mv-unit">For unit</label>
                  <select id="mv-unit" name="to_unit" defaultValue={pre.to} className={inputCls}><option value="">—</option>{consumers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                {otherStores.length > 0 && (
                  <div><label className={labelCls} htmlFor="mv-to">To store (transfers)</label>
                    <select id="mv-to" name="to_store" className={inputCls}><option value="">—</option>{otherStores.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                )}
                <div><label className={labelCls} htmlFor="mv-person">Person</label><input id="mv-person" name="person" maxLength={80} placeholder="Who took or brought it" defaultValue={pre.person} list="mv-people" autoComplete="off" className={inputCls} />
                  <datalist id="mv-people">{uniq("person").map((x) => <option key={x} value={x} />)}</datalist></div>
                <div className="sm:col-span-2"><label className={labelCls} htmlFor="mv-note">Note</label><input id="mv-note" name="note" maxLength={200} placeholder="Bill number, reason" className={inputCls} /></div>
                <div className="flex items-end"><Submit className={btnPrimary}>Record</Submit></div>
                <KeepFields names={["kind", "dept", "to_unit", "to_store", "person"]} />
              </ActionForm>
            )}
          </Section>
        </div>
      )}
      <Section flush title={filtered ? `Movements of ${filtered.name}` : "Movements"} right={filtered ? <Link className={btnGhost} href={`/inventory/moves${s.qs}`}>Every item</Link> : undefined}>
        {!rows.length ? <Empty>No movements yet.</Empty> : (
          <Table head={[{ label: "When" }, { label: "Item" }, { label: "What" }, { label: "Quantity", right: true }, { label: "To / from" }, { label: "Note" }, { label: "By" }, { label: "" }]}>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className={td}>{new Date(m.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(m.at)}</td>
                <td className={td}>{m.item?.name}</td><td className={td}>{MOVE_KIND[m.kind] ?? m.kind}</td>
                <td className={`${td} text-right tabular-nums`}>{m.kind === "issued" ? "−" : m.kind === "adjusted" && Number(m.qty) < 0 ? "" : "+"}{qty(m.qty)} {m.item?.unit}</td>
                <td className={td}>{[m.dept, m.to_unit_id ? unitName.get(m.to_unit_id) ?? "another unit" : null, m.person].filter(Boolean).join(" · ") || "—"}</td>
                <td className={td}>{m.note ?? ""}</td>
                <td className={td}>{m.by?.full_name ?? ""}</td>
                <td className={`${td} text-right`}>{s.canAct && m.item?.id && m.kind !== "transfer" ? <Link href={again(m)} className="text-[13px] text-cx-link hover:underline">Again</Link> : null}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
