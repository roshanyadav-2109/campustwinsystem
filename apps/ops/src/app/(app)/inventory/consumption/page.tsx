/* eslint-disable @typescript-eslint/no-explicit-any */
import { storeScope, INV_TABS } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputBase, btnGhost } from "@/components/ui";
import { addDays, fmtDate, todayIST } from "@/lib/format";

export const metadata = { title: "Consumption" };

const day = (v: string | undefined, d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : d);

// What the store issued in a period, by receiving unit (mess, hostel, facility zone ...) and department, item by item.
export default async function Consumption({ searchParams }: { searchParams: Promise<{ u?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await storeScope(sp);
  if (!s.store) return (<><PageHeader title="Consumption" /><Section><Empty>No store is assigned to you yet.</Empty></Section></>);
  const to = day(sp.to, todayIST()); const from = day(sp.from, addDays(to, -29));
  const { data } = await s.ldb.rpc("ops_inv_consumption", { p_store: s.store.id, p_from: from, p_to: to });
  const rows = (data ?? []) as any[];
  const groups = new Map<string, any[]>();
  for (const r of rows) { const k = r.to_unit || r.dept || "Not stated"; groups.set(k, [...(groups.get(k) ?? []), r]); }
  return (
    <>
      <PageHeader title="Consumption" sub="Everything issued from this store in a period, by the unit or department that received it." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory/consumption" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory/consumption" qs={s.qs} />
      <form action="/inventory/consumption" className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="u" value={s.store.id} />
        <label className="text-[13px] text-cx-text-2">From <input type="date" name="from" defaultValue={from} className={inputBase} /></label>
        <label className="text-[13px] text-cx-text-2">to <input type="date" name="to" defaultValue={to} className={inputBase} /></label>
        <button className={btnGhost}>Show</button>
        <a className={btnGhost} href={`/inventory/export?u=${s.store.id}&what=consumption&from=${from}&to=${to}`}>Download (CSV)</a>
        <a className={btnGhost} href={`/inventory/export?u=${s.store.id}&what=items`}>Stock list (CSV)</a>
      </form>
      <p className="mb-2 text-[13px] text-cx-muted">{fmtDate(from)} to {fmtDate(to)}</p>
      {!rows.length ? <Section><Empty>Nothing issued in this period (a period is at most 400 days).</Empty></Section> : (
        <div className="space-y-4">
          {[...groups.entries()].map(([g, list]) => (
            <Section key={g} flush title={g}>
              <Table head={[{ label: "Item" }, { label: "Department" }, { label: "Quantity", right: true }, { label: "Times", right: true }]}>
                {list.map((r, i) => (
                  <tr key={i}><td className={td}>{r.item}</td><td className={td}>{r.dept || "—"}</td>
                    <td className={`${td} text-right tabular-nums`}>{qty(r.qty)} {r.unit}</td><td className={`${td} text-right tabular-nums`}>{r.moves}</td></tr>
                ))}
              </Table>
            </Section>
          ))}
        </div>
      )}
    </>
  );
}
