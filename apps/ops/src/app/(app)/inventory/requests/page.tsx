/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { storeScope, INV_TABS, PR_STATUS } from "@/lib/inventory/data";
import { UnitSwitch, SectionTabs, qty, money } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtDate } from "@/lib/format";
import { raiseRequest, decideRequest, receiveRequest } from "../actions";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Purchase requests" };

const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { requested: "warn", approved: "ok", ordered: "ok", received: "off", rejected: "bad", cancelled: "off" };
const tone = (st: string) => TONE[st] ?? "off";

// Simple purchase requests: store staff ask, the store head (or the stores head) approves, the store marks it ordered and
// receives the goods into stock. Payment to the supplier is outside Operations (Eternity Finance, later link).
export default async function Requests({ searchParams }: { searchParams: Promise<{ u?: string; item?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await storeScope(sp);
  if (!s.store) return (<><PageHeader title="Purchase requests" /><Section><Empty>No store is assigned to you yet.</Empty></Section></>);
  let rq = s.ldb.schema("ops").from("inventory_purchase_request").select("id, item_id, item_name, qty, unit, est_cost, needed_by, reason, vendor, status, decision_note, received_qty, created_at, requested_by, decided_by")
    .eq("store_unit_id", s.store.id).order("created_at", { ascending: false }).limit(200);
  if (sp.all !== "1") rq = rq.in("status", ["requested", "approved", "ordered"]);
  const [reqs, items] = await Promise.all([withPeople(s.ldb, rq, [staffLink("requested_by", "req"), staffLink("decided_by", "dec")]), s.ldb.schema("ops").from("inventory_item").select("id, name, unit, reorder_qty").eq("store_unit_id", s.store.id).eq("active", true).order("name").limit(2000)]);
  const rows = (reqs.data ?? []) as any[];
  const list = (items.data ?? []) as any[];
  const pre = list.find((i) => String(i.id) === sp.item);
  const canDecide = s.isStoreHead || s.isHead;
  return (
    <>
      <PageHeader title="Purchase requests" sub="Ask for goods, approve, order and receive them into stock." />
      <UnitSwitch units={s.stores} current={s.store.id} base="/inventory/requests" label="Store" />
      <SectionTabs items={INV_TABS} at="/inventory/requests" qs={s.qs} />
      <div className="mb-3 flex gap-1.5">
        <Link href={`/inventory/requests${s.qs}`} className={`rounded-md border px-2.5 py-1 text-[13px] ${sp.all !== "1" ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2"}`}>Open</Link>
        <Link href={`/inventory/requests${s.qs}&all=1`} className={`rounded-md border px-2.5 py-1 text-[13px] ${sp.all === "1" ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2"}`}>All</Link>
      </div>
      <Section flush>
        {!rows.length ? <Empty>No requests here.</Empty> : (
          <Table head={[{ label: "#" }, { label: "Item" }, { label: "Quantity", right: true }, { label: "Cost (est.)", right: true }, { label: "Asked by" }, { label: "Status" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.id}</td>
                <td className={td}><span className="font-medium text-cx-text">{r.item_name}</span>{!r.item_id && r.status !== "received" ? <span className="ml-1 text-[12px] text-cx-muted">new item</span> : null}
                  {r.reason ? <span className="block text-[12.5px] text-cx-muted">{r.reason}</span> : null}
                  {r.needed_by ? <span className="block text-[12.5px] text-cx-muted">Needed by {fmtDate(r.needed_by)}</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(r.qty)} {r.unit}{r.received_qty != null ? <span className="block text-[12px] text-cx-muted">got {qty(r.received_qty)}</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{r.est_cost != null ? money(r.est_cost) : "—"}</td>
                <td className={td}>{r.req?.full_name ?? ""}<span className="block text-[12px] text-cx-muted">{fmtDate(String(r.created_at).slice(0, 10))}</span></td>
                <td className={td}><Status tone={tone(r.status)}>{PR_STATUS[r.status] ?? r.status}</Status>
                  {r.vendor ? <span className="block text-[12px] text-cx-muted">{r.vendor}</span> : null}
                  {r.decision_note ? <span className="block text-[12px] text-cx-muted">{r.dec?.full_name ? `${r.dec.full_name}: ` : ""}{r.decision_note}</span> : null}</td>
                <td className={`${td} text-right`}>
                  {s.canAct && (
                    <div className="flex flex-col items-end gap-1.5">
                      {r.status === "requested" && canDecide && (
                        <ActionForm action={decideRequest} className="inline-flex flex-wrap justify-end gap-1">
                          <input type="hidden" name="id" value={r.id} />
                          <input name="note" maxLength={200} placeholder="Note" aria-label="Decision note" className={`${inputCls} !w-28`} />
                          <button name="act" value="approved" className={btnGhost}>Approve</button>
                          <button name="act" value="rejected" className={btnGhost}>Decline</button>
                        </ActionForm>
                      )}
                      {r.status === "approved" && (
                        <ActionForm action={decideRequest} className="inline-flex gap-1">
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="act" value="ordered" />
                          <input name="vendor" maxLength={120} placeholder="Supplier" aria-label="Supplier" defaultValue={r.vendor ?? ""} className={`${inputCls} !w-32`} />
                          <Submit className={btnGhost}>Ordered</Submit>
                        </ActionForm>
                      )}
                      {(r.status === "approved" || r.status === "ordered") && (
                        <ActionForm action={receiveRequest} className="inline-flex gap-1">
                          <input type="hidden" name="id" value={r.id} />
                          <input name="qty" inputMode="decimal" defaultValue={String(r.qty)} aria-label="Quantity received" className={`${inputCls} !w-20`} />
                          <Submit className={btnGhost}>Received</Submit>
                        </ActionForm>
                      )}
                      {["requested", "approved", "ordered"].includes(r.status) && (canDecide || r.requested_by === s.ctx.staff.id) && (
                        <ActBtn action={decideRequest} fields={{ id: r.id, act: "cancelled" }} label="Cancel" quiet confirm="Cancel this request?" />
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {s.canAct && (
        <div className="mt-4">
          <Section title="Ask to buy" desc="Choose an item of this store, or write the name of a new one.">
            <ActionForm action={raiseRequest} reset className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
              <input type="hidden" name="store" value={s.store.id} />
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="pr-item">Item</label>
                <select id="pr-item" name="item" defaultValue={pre?.id ?? ""} className={inputCls}><option value="">A new item (write its name)</option>
                  {list.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="pr-name">New item name</label><input id="pr-name" name="item_name" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pr-unit">Unit (new item)</label><input id="pr-unit" name="unit" maxLength={20} placeholder="piece" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pr-qty">Quantity</label><input id="pr-qty" name="qty" inputMode="decimal" defaultValue={pre && Number(pre.reorder_qty) ? String(pre.reorder_qty) : ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pr-cost">Estimated cost (₹)</label><input id="pr-cost" name="cost" inputMode="decimal" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pr-need">Needed by</label><input id="pr-need" name="needed_by" type="date" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pr-vendor">Supplier (if known)</label><input id="pr-vendor" name="vendor" maxLength={120} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="pr-why">Why</label><input id="pr-why" name="reason" maxLength={300} className={inputCls} /></div>
              <div className="flex items-end"><Submit className={btnPrimary}>Raise request</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </>
  );
}
