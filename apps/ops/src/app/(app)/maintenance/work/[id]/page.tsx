import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getOpsCtx, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, linkCls, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { assignWorkOrder } from "../../actions";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { drawItems, WorkPanel, type WorkOrder, type Part } from "@/lib/facilities/work-panel";
import { catLabel, fmtWhen } from "@/lib/facilities/labels";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Work order" };

const WO_COLS = "id, title, status, priority, category, unit_id, request_id, pm_schedule_id, assignee_staff_id, vendor, due_at, started_at, finished_at, labour_cost, vendor_cost, notes, facility:facility!facility_id(name), asset:asset!asset_id(id, code, name)";

// A work order with no request (preventive or made by the desk). One that came from a request opens the request instead.
export default async function WorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOpsCtx();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = loose(ctx.db);
  const { data } = await withPeople(db, db.schema("ops").from("work_order").select(WO_COLS).eq("id", id).maybeSingle(), [staffLink("assignee_staff_id", "assignee")]);
  if (!data) notFound();
  const wo = data as WorkOrder & { facility: { name: string } | null; asset: { id: number; code: string; name: string } | null };
  if (wo.request_id) redirect(`/maintenance/${wo.request_id}`);
  const zone = ctx.units.find((u) => u.id === wo.unit_id);
  const desk = !ctx.readOnly && !!zone && zone.myRole !== "viewer";
  const canWork = !ctx.readOnly && (desk || wo.assignee_staff_id === ctx.staff.id);
  const live = wo.status !== "done" && wo.status !== "cancelled";
  const [{ data: parts }, itemsRes, { data: log }, staffRes] = await Promise.all([
    db.schema("ops").from("work_order_part").select("id, qty, at, item:item_id(name, unit)").eq("work_order_id", id).order("at"),
    canWork ? db.rpc("opsg_draw_items", { p_for: null, p_wo: id }) : Promise.resolve({ data: [] }),
    db.schema("ops").from("maintenance_log").select("at, action, note, by_name").eq("work_order_id", id).order("at"),
    desk && live ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
  ]);
  return (
    <>
      <PageHeader title={`#${wo.id} ${wo.title}`} sub={<>{catLabel(wo.category)}{wo.facility ? ` · ${wo.facility.name}` : ""}{zone ? ` · ${zone.name}` : ""}{wo.pm_schedule_id ? " · preventive" : ""}</>} />
      {unitsOf(ctx, "facility_zone").length > 0 && <MaintenanceTabs />}
      <div className="max-w-3xl space-y-4">
        {wo.asset && <p className="text-[13.5px]">Asset: <Link className={linkCls} href={`/assets/${wo.asset.id}`}>{wo.asset.code} {wo.asset.name}</Link></p>}
        <WorkPanel wo={wo} parts={(parts ?? []) as Part[]} items={drawItems(itemsRes.data)} canWork={canWork} desk={desk} />
        {desk && live && (
          <Section title={wo.assignee_staff_id || wo.vendor ? "Re-assign" : "Assign"}>
            <ActionForm action={assignWorkOrder} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={wo.id} />
              <div><label htmlFor="assignee" className={labelCls}>Technician</label><select id="assignee" name="assignee" defaultValue={wo.assignee_staff_id ?? ""} className={inputCls}>
                <option value="">None (vendor only)</option>{((staffRes.data ?? []) as { id: number; full_name: string }[]).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
              <div><label htmlFor="vendor" className={labelCls}>Vendor (optional)</label><input id="vendor" name="vendor" maxLength={160} defaultValue={wo.vendor ?? ""} className={inputCls} /></div>
              <div><label htmlFor="due_day" className={labelCls}>Due (optional)</label><input id="due_day" name="due_day" type="date" className={inputCls} /></div>
              <div><label htmlFor="due_time" className={labelCls}>Time</label><input id="due_time" name="due_time" type="time" className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={1000} className={inputCls} /></div>
              <div><Submit className={btnPrimary} pending="Assigning">Save</Submit></div>
            </ActionForm>
          </Section>
        )}
        <Section title="History" flush>
          <ul className="divide-y divide-cx-line text-[13px]">
            {((log ?? []) as { at: string; action: string; note: string | null; by_name: string | null }[]).map((l, i) => (
              <li key={i} className="flex gap-3 px-5 py-2"><span className="w-32 shrink-0 text-cx-muted">{fmtWhen(l.at)}</span>
                <span className="text-cx-text-2"><b className="font-medium text-cx-text">{l.action}</b>{l.by_name ? ` · ${l.by_name}` : ""}{l.note ? <span className="block">{l.note}</span> : null}</span></li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
