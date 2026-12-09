/* eslint-disable @typescript-eslint/no-explicit-any */
import { purCtx, PUR_TABS, staffNames, num } from "@/lib/purchase/data";
import { SectionTabs, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { CallForm } from "@/lib/purchase/forms";

export const metadata = { title: "Issue to staff" };

const WORD: Record<string, string> = { issued: "Waiting to be acknowledged", acknowledged: "Acknowledged", returned: "Returned" };

// Store issue: stock leaves the store for a department and a person; the person acknowledges in CampusTwin (or the store desk
// records the paper acknowledgement for someone with no login); returns go back into stock (good) or are recorded (damaged).
export default async function Issues() {
  const { ldb, access, canWrite, ctx } = await purCtx();
  if (!access.reader) return (<><PageHeader title="Issue to staff" /><Section><Empty>The issue register is for the store desk, the principal, finance and Management.</Empty></Section></>);
  const o = ldb.schema("ops");
  const [is, it, dp, st] = await Promise.all([
    o.from("store_issue").select("*").order("issued_at", { ascending: false }).limit(300),
    access.desk ? ldb.rpc("pur_item_list") : Promise.resolve({ data: [] as any[] }),
    ldb.from("department").select("id, name").order("name").limit(500),
    access.desk ? ldb.from("staff").select("id, full_name").is("left_on", null).order("full_name").limit(2000) : Promise.resolve({ data: [] as any[] }),
  ]);
  const rows = (is.data ?? []) as any[];
  const [by, itm] = await Promise.all([
    staffNames(ldb, rows.map((r) => r.issued_by)),
    rows.length ? o.from("inventory_item").select("id, name, unit").in("id", [...new Set(rows.map((r) => num(r.item_id)))]) : Promise.resolve({ data: [] as any[] }),
  ]);
  const im = new Map(((itm.data ?? []) as any[]).map((i) => [num(i.id), i]));
  const desk = access.desk && canWrite;
  const stores = new Map(ctx.units.filter((u) => u.kind === "store").map((u) => [u.id, u.name]));
  return (
    <>
      <PageHeader title="Issue to staff" sub="Stock that leaves the store for a department and a person, with their acknowledgement and any returns." />
      <SectionTabs items={PUR_TABS} at="/inventory/issues" qs="" />
      <div className="grid gap-4">
        {desk && (
          <Section title="Issue stock">
            <CallForm fn="pur_issue_create" ok="Issued." submit="Issue" kind="primary" className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="is-it">Item</label>
                <select id="is-it" name="o_item_id" required className={inputCls}><option value="">Choose</option>
                  {((it.data ?? []) as any[]).map((i) => <option key={i.id} value={i.id}>{i.name} ({stores.get(num(i.store_unit_id)) ?? "store"}, {qty(i.stock)} {i.unit})</option>)}</select></div>
              <div><label className={labelCls} htmlFor="is-q">Quantity</label><input id="is-q" name="o_qty" inputMode="decimal" required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="is-d">Department or section (or write the name) <span className="text-cx-bad" aria-hidden="true">*</span></label>
                <select id="is-d" name="o_department_id" className={inputCls}><option value="">Other (write it)</option>{((dp.data ?? []) as any[]).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="is-dn">Or write the name <span className="text-cx-bad" aria-hidden="true">*</span></label><input id="is-dn" name="o_dept_name" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="is-p">Given to (or write the name) <span className="text-cx-bad" aria-hidden="true">*</span></label>
                <select id="is-p" name="o_to_staff_id" className={inputCls}><option value="">Someone without a login (write the name)</option>{((st.data ?? []) as any[]).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="is-pn">Name, if not in the list <span className="text-cx-bad" aria-hidden="true">*</span></label><input id="is-pn" name="o_to_name" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="is-w">For</label><input id="is-w" name="o_purpose" maxLength={200} className={inputCls} /></div>
            </CallForm>
          </Section>
        )}
        <Section flush>
          {!rows.length ? <Empty>Nothing has been issued yet.</Empty> : (
            <Table head={[{ label: "Issue" }, { label: "Item" }, { label: "Given to" }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => {
                const i = im.get(num(r.item_id));
                const out = num(r.qty) - num(r.returned_qty);
                return (
                  <tr key={r.id}>
                    <td className={td}><span className="font-medium text-cx-text">{r.issue_no}</span><span className="block text-[12px] text-cx-muted">{fmtDate(String(r.issued_at).slice(0, 10))}{by.get(num(r.issued_by)) ? `, by ${by.get(num(r.issued_by))}` : ""}</span></td>
                    <td className={td}>{i?.name} <span className="text-cx-muted">{qty(r.qty)} {i?.unit}</span>{num(r.returned_qty) ? <span className="block text-[12px] text-cx-muted">{qty(r.returned_qty)} returned</span> : null}{r.purpose ? <span className="block text-[12px] text-cx-muted">{r.purpose}</span> : null}</td>
                    <td className={td}>{r.to_name}<span className="block text-[12px] text-cx-muted">{r.dept_name}</span></td>
                    <td className={td}><Status tone={r.status === "issued" ? "warn" : r.status === "acknowledged" ? "ok" : "off"}>{WORD[r.status] ?? r.status}</Status>{r.ack_note ? <span className="block text-[12px] text-cx-muted">{r.ack_note}</span> : null}</td>
                    <td className={`${td} text-right`}>
                      <div className="flex flex-col items-end gap-1.5">
                        {desk && r.status === "issued" && r.to_staff_id == null && <CallForm fn="pur_issue_ack" fields={{ a_p_id: r.id, a_p_note: "Signed for on paper" }} ok="Recorded." submit="Signed on paper" />}
                        {desk && out > 0 && (
                          <CallForm fn="pur_issue_return" fields={{ a_p_id: r.id }} ok="Return recorded." submit="Take back" className="inline-flex flex-wrap items-end justify-end gap-1">
                            <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Quantity returned <input name="a_p_qty" required inputMode="decimal" defaultValue={String(out)} aria-label="Quantity returned" className={`${inputCls} !w-16`} /></label>
                            <select name="a_p_condition" aria-label="Condition" className={`${inputCls} !w-24`}><option value="good">Good</option><option value="damaged">Damaged</option></select>
                            <input name="a_p_note" placeholder="Note (damaged)" aria-label="Note" maxLength={200} className={`${inputCls} !w-28`} />
                          </CallForm>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
