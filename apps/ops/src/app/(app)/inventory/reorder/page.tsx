/* eslint-disable @typescript-eslint/no-explicit-any */
import { purCtx, PUR_TABS, num } from "@/lib/purchase/data";
import { SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";
import { CallForm } from "@/lib/purchase/forms";

export const metadata = { title: "Reorder" };

export default async function Reorder() {
  const { ldb, access, canWrite } = await purCtx();
  if (!access.desk) return (<><PageHeader title="Reorder" /><Section><Empty>Reorder suggestions are for the store desk.</Empty></Section></>);
  const { data } = await ldb.rpc("pur_reorder_list");
  const rows = (data ?? []) as any[];
  const stores = [...new Map(rows.map((r) => [num(r.store_unit_id), r.store])).entries()];
  return (
    <>
      <PageHeader title="Reorder" sub="Items at or below their reorder level, less what is already on order or in a request." />
      <SectionTabs items={PUR_TABS} at="/inventory/reorder" qs="" />
      {!rows.length ? <Section><Empty>Nothing is at its reorder level.</Empty></Section> : stores.map(([sid, sname]) => (
        <div key={sid} className="mb-4">
          <Section title={sname} flush
            right={canWrite ? <CallForm fn="pur_reorder_draft" fields={{ j_p_items: JSON.stringify(rows.filter((r) => num(r.store_unit_id) === sid && num(r.suggested) > 0).map((r) => num(r.item_id))) }} go="/inventory/requests/{id}" ok="Draft request made. Add the estimated rates, then send it." submit="Make a draft request" kind="primary" /> : null}>
            <Table head={[{ label: "Item" }, { label: "In stock", right: true }, { label: "Level", right: true }, { label: "On order", right: true }, { label: "Suggested", right: true }]}>
              {rows.filter((r) => num(r.store_unit_id) === sid).map((r) => (
                <tr key={r.item_id}>
                  <td className={td}><span className="font-medium text-cx-text">{r.name}</span></td>
                  <td className={`${td} text-right tabular-nums`}>{qty(r.stock)} {r.unit}</td>
                  <td className={`${td} text-right tabular-nums`}>{qty(r.min_stock)}</td>
                  <td className={`${td} text-right tabular-nums`}>{qty(r.on_order)}</td>
                  <td className={`${td} text-right tabular-nums`}>{qty(r.suggested)}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      ))}
    </>
  );
}
