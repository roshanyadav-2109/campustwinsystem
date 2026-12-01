/* eslint-disable @typescript-eslint/no-explicit-any */
import { storeScope, INV_TABS } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import { postCount } from "../actions";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Stock check" };

// Count what is on the shelves; a difference is corrected by an 'adjusted' movement. Store staff may post a surplus;
// a shortfall (a write-off) needs the store head or the stores head, and is written to the audit trail.
export default async function Count({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await storeScope(await searchParams);
  if (!s.store) return (<><PageHeader title="Stock check" /><Section><Empty>No store is assigned to you yet.</Empty></Section></>);
  const [items, hist] = await Promise.all([
    s.ldb.schema("ops").from("inventory_item").select("id, name, unit, stock, category").eq("store_unit_id", s.store.id).eq("active", true).order("category", { nullsFirst: false }).order("name").limit(2000),
    withPeople(s.ldb, s.ldb.schema("ops").from("inventory_count").select("id, system_qty, counted_qty, variance, note, at, by_staff, item:inventory_item!item_id(name, unit)").eq("store_unit_id", s.store.id).order("at", { ascending: false }).limit(100), [staffLink("by_staff", "by")]),
  ]);
  const list = (items.data ?? []) as any[];
  const past = (hist.data ?? []) as any[];
  return (
    <>
      <PageHeader title="Stock check" sub="Write what you count; leave an item empty to skip it. Only differences change the stock." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory/count" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory/count" qs={s.qs} />
      {s.canAct && (
        <div className="mb-4">
          <Section flush title="Count sheet" desc={s.isStoreHead || s.isHead ? undefined : "Shortfalls are posted by the store head; ask them if a count is lower than the stock."}>
            {!list.length ? <Empty>No items in this store yet.</Empty> : (
              <ActionForm action={postCount}>
                <input type="hidden" name="store" value={s.store.id} />
                <Table head={[{ label: "Item" }, { label: "In the books", right: true }, { label: "Counted" }, { label: "Note" }]}>
                  {list.map((i) => (
                    <tr key={i.id}>
                      <td className={td}><span className="font-medium text-cx-text">{i.name}</span>{i.category ? <span className="ml-1.5 text-[12.5px] text-cx-muted">{i.category}</span> : null}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(i.stock)} {i.unit}</td>
                      <td className={td}><input name={`c_${i.id}`} inputMode="decimal" aria-label={`Counted ${i.name}`} className={`${inputBase} w-24`} /></td>
                      <td className={td}><input name={`n_${i.id}`} maxLength={200} aria-label={`Note for ${i.name}`} className={`${inputBase} w-40`} /></td>
                    </tr>
                  ))}
                </Table>
                <div className="border-t border-cx-line px-5 py-3"><Submit className={btnPrimary} pending="Posting">Post the count</Submit></div>
              </ActionForm>
            )}
          </Section>
        </div>
      )}
      <Section flush title="Earlier counts">
        {!past.length ? <Empty>No count yet.</Empty> : (
          <Table head={[{ label: "When" }, { label: "Item" }, { label: "Books", right: true }, { label: "Counted", right: true }, { label: "Difference", right: true }, { label: "Note" }, { label: "By" }]}>
            {past.map((c) => (
              <tr key={c.id}>
                <td className={td}>{new Date(c.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(c.at)}</td>
                <td className={td}>{c.item?.name}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(c.system_qty)}</td><td className={`${td} text-right tabular-nums`}>{qty(c.counted_qty)}</td>
                <td className={`${td} text-right tabular-nums ${Number(c.variance) < 0 ? "text-cx-bad" : ""}`}>{Number(c.variance) > 0 ? "+" : ""}{qty(c.variance)}</td>
                <td className={td}>{c.note ?? ""}</td><td className={td}>{c.by?.full_name ?? ""}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
