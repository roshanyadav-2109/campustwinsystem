import Link from "next/link";
import { storeScope, INV_TABS, ITEM_COLS, type Item } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveItem } from "../actions";
import { ItemImport } from "./item-import";
import { DetailsForm } from "@/components/import/details-form";

export const metadata = { title: "Items and stock" };

function ItemFields({ i }: { i?: Item }) {
  const f = (n: string, l: string, v: string | number | null | undefined, ph = "") => (
    <div><label className={labelCls} htmlFor={`${n}-${i?.id ?? "new"}`}>{l}</label><input id={`${n}-${i?.id ?? "new"}`} name={n} required={n === "name"} defaultValue={v ?? ""} placeholder={ph} className={inputCls} /></div>
  );
  return (
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
      {f("name", "Name", i?.name)}{f("category", "Category", i?.category, "Stationery")}{f("unit", "Unit", i?.unit ?? "piece", "kg, box, piece")}
      {f("code", "Code", i?.code)}{f("min", "Minimum", i?.min_stock ?? 0)}{f("reorder", "Usual order", i?.reorder_qty ?? 0)}
      {!i && f("opening", "Opening stock", "", "0")}
    </div>
  );
}

export default async function Items({ searchParams }: { searchParams: Promise<{ u?: string; q?: string; item?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await storeScope(sp);
  if (!s.store) return (<><PageHeader title="Items and stock" /><Section><Empty>No store is assigned to you yet.</Empty></Section></>);
  const q = (sp.q ?? "").replace(/[%_,()]/g, " ").trim().slice(0, 60);
  let query = s.ldb.schema("ops").from("inventory_item").select(ITEM_COLS).eq("store_unit_id", s.store.id).order("name").limit(1000);
  if (sp.all !== "1") query = query.eq("active", true);
  if (q) query = query.or(`name.ilike.%${q}%,code.ilike.%${q}%,category.ilike.%${q}%`);
  const { data } = await query;
  const items = (data ?? []) as Item[];
  const open = items.find((i) => String(i.id) === sp.item) ?? null;
  const base = `/inventory/items${s.qs}`;
  const { data: kept } = open ? await s.ldb.schema("ops").from("kept_detail").select("id, heading, value").eq("item_id", open.id).order("id") : { data: null };
  return (
    <>
      <PageHeader title="Items and stock" sub="Stock changes only through movements: receive, issue, return, a stock check or a transfer." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory/items" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory/items" qs={s.qs} />
      <form action="/inventory/items" className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="u" value={s.store.id} />
        <input name="q" defaultValue={q} placeholder="Name, code or category" aria-label="Search items" className={`${inputBase} w-64 max-w-full`} />
        <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="all" value="1" defaultChecked={sp.all === "1"} /> Not in use too</label>
        <button className={btnGhost}>Search</button>
      </form>
      {open && s.canAct && (
        <div className="mb-4">
          <Section title={`Edit ${open.name}`} right={<Link href={base} className={btnGhost}>Close</Link>}>
            <ActionForm action={saveItem} className="space-y-3">
              <input type="hidden" name="id" value={open.id} />
              <ItemFields i={open} />
              <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="active" value="0" defaultChecked={!open.active} /> No longer in use (hidden from lists)</label>
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
            {!!kept?.length && <DetailsForm key={open.id} kind="item" record={open.id} rows={kept} canEdit={s.canAct} />}
          </Section>
        </div>
      )}
      <Section flush title={`${items.length} item${items.length === 1 ? "" : "s"}`}>
        {!items.length ? <Empty>{q ? "Nothing matches." : "No items in this store yet."}</Empty> : (
          <Table head={[{ label: "Item" }, { label: "Code" }, { label: "In stock", right: true }, { label: "Minimum", right: true }, { label: "" }]}>
            {items.map((i) => (
              <tr key={i.id} className={i.active ? "" : "opacity-60"}>
                <td className={td}><span className="font-medium text-cx-text">{i.name}</span>{i.category ? <span className="ml-1.5 text-[12.5px] text-cx-muted">{i.category}</span> : null}</td>
                <td className={td}>{i.code ?? "—"}</td>
                <td className={`${td} text-right tabular-nums`}>{Number(i.min_stock) > 0 && Number(i.stock) <= Number(i.min_stock) ? <Status tone={Number(i.stock) === 0 ? "bad" : "warn"}>{qty(i.stock)} {i.unit}</Status> : `${qty(i.stock)} ${i.unit}`}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(i.min_stock)}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  <Link className={btnGhost} href={`/inventory/moves${s.qs}&item=${i.id}`}>Movements</Link>
                  {s.canAct && <Link className={`${btnGhost} ml-1.5`} href={`${base}&item=${i.id}`}>Edit</Link>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {s.canAct && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title="Add an item">
            <ActionForm action={saveItem} reset className="space-y-3">
              <input type="hidden" name="store" value={s.store.id} />
              <ItemFields />
              <Submit className={btnPrimary}>Add to {s.store.name}</Submit>
            </ActionForm>
          </Section>
          <Section title="Add items from a file" desc="Names already in this store get their details updated; their stock is left alone. Opening stock is taken in for new items only.">
            <ItemImport store={s.store.id} />
          </Section>
        </div>
      )}
    </>
  );
}
