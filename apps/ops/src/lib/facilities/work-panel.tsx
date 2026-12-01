import { Section, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { updateWork, issuePart } from "@/app/(app)/maintenance/actions";
import { WO_STATUS, OPEN_WO, dueIn, fmtWhen, money, isPast } from "@/lib/facilities/labels";

export type WorkOrder = { id: number; title: string; status: string; priority: string; category: string; unit_id: number; request_id: number | null; pm_schedule_id: number | null;
  assignee_staff_id: number | null; vendor: string | null; due_at: string | null; started_at: string | null; finished_at: string | null;
  labour_cost: number | null; vendor_cost: number | null; notes: string | null; assignee: { full_name: string } | null };
export type Part = { id: number; qty: number; at: string; item: { name: string; unit: string } | null };
export type Item = { id: number; name: string; unit: string; stock: number };
/** Rows of public.opsg_draw_items (0420: only stores linked to the work order's zone, or that the person works in). */
export const drawItems = (rows: unknown): Item[] =>
  ((rows ?? []) as { item_id: number; name: string; unit: string; stock: number; store_name: string }[])
    .map((r) => ({ id: r.item_id, name: `${r.name} · ${r.store_name}`, unit: r.unit, stock: Number(r.stock) }));

// One work order: who is on it, progress and costs, parts drawn from the store. The technician on it and the zone's
// staff may update it (the database checks); only the zone's staff may cancel.
export function WorkPanel({ wo, parts, items, canWork, desk }: { wo: WorkOrder; parts: Part[]; items: Item[]; canWork: boolean; desk: boolean }) {
  const live = OPEN_WO.includes(wo.status);
  const tone = wo.status === "done" ? "ok" : wo.status === "cancelled" ? "off" : isPast(wo.due_at) ? "bad" : "warn";
  return (
    <Section title={`Work order #${wo.id}`} right={<Status tone={tone}>{WO_STATUS[wo.status] ?? wo.status}{live && wo.due_at ? ` · ${dueIn(wo.due_at)}` : ""}</Status>}>
      <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-[13.5px]">
        <dt className="text-cx-muted">Technician</dt><dd>{wo.assignee?.full_name ?? "None"}</dd>
        {wo.vendor && <><dt className="text-cx-muted">Vendor</dt><dd>{wo.vendor}</dd></>}
        <dt className="text-cx-muted">Fix by</dt><dd>{fmtWhen(wo.due_at)}</dd>
        {wo.started_at && <><dt className="text-cx-muted">Started</dt><dd>{fmtWhen(wo.started_at)}</dd></>}
        {wo.finished_at && <><dt className="text-cx-muted">Finished</dt><dd>{fmtWhen(wo.finished_at)}</dd></>}
        {(wo.labour_cost != null || wo.vendor_cost != null) && <><dt className="text-cx-muted">Cost</dt><dd>{[wo.labour_cost != null && `labour ${money(wo.labour_cost)}`, wo.vendor_cost != null && `vendor ${money(wo.vendor_cost)}`].filter(Boolean).join(", ")}</dd></>}
        {wo.notes && <><dt className="text-cx-muted">Notes</dt><dd className="whitespace-pre-line">{wo.notes}</dd></>}
      </dl>
      {parts.length > 0 && (
        <div className="mt-4 -mx-5 border-t border-cx-line">
          <Table head={[{ label: "Part" }, { label: "Qty", right: true }, { label: "When" }]}>
            {parts.map((p) => <tr key={p.id}><td className={td}>{p.item?.name}</td><td className={`${td} text-right tabular-nums`}>{p.qty} {p.item?.unit}</td><td className={td}>{fmtWhen(p.at)}</td></tr>)}
          </Table>
        </div>
      )}
      {canWork && live && (
        <div className="mt-4 space-y-4 border-t border-cx-line pt-4">
          <ActionForm action={updateWork} className="space-y-2" reset>
            <input type="hidden" name="id" value={wo.id} />
            <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
              <div><label htmlFor={`st-${wo.id}`} className={labelCls}>Status</label>
                <select id={`st-${wo.id}`} name="status" defaultValue={wo.status === "assigned" || wo.status === "open" ? "in_progress" : wo.status} className={inputCls}>
                  <option value="in_progress">In progress</option><option value="on_hold">On hold (waiting for parts or access)</option><option value="done">Done</option>
                  {desk && <option value="cancelled">Cancel this work order</option>}
                </select></div>
              <div><label htmlFor={`nt-${wo.id}`} className={labelCls}>Note</label><input id={`nt-${wo.id}`} name="note" maxLength={1000} className={inputCls} placeholder="What was done or what is needed" /></div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div><label htmlFor={`lc-${wo.id}`} className={labelCls}>Labour cost (₹)</label><input id={`lc-${wo.id}`} name="labour" inputMode="decimal" className={`${inputBase} w-32`} /></div>
              <div><label htmlFor={`vc-${wo.id}`} className={labelCls}>Vendor bill (₹)</label><input id={`vc-${wo.id}`} name="vendor_cost" inputMode="decimal" className={`${inputBase} w-32`} /></div>
              <Submit className={btnPrimary} pending="Saving">Save</Submit>
            </div>
          </ActionForm>
          {items.length > 0 && (
            <ActionForm action={issuePart} className="flex flex-wrap items-end gap-2" reset>
              <input type="hidden" name="id" value={wo.id} />
              <div className="min-w-48 flex-1"><label htmlFor={`it-${wo.id}`} className={labelCls}>Parts from the store</label>
                <select id={`it-${wo.id}`} name="item" required defaultValue="" className={inputCls}><option value="" disabled>Choose an item</option>
                  {items.map((i) => <option key={i.id} value={i.id} disabled={i.stock <= 0}>{i.name} ({i.stock} {i.unit} left)</option>)}</select></div>
              <div><label htmlFor={`q-${wo.id}`} className={labelCls}>Qty</label><input id={`q-${wo.id}`} name="qty" inputMode="decimal" required className={`${inputBase} w-20`} /></div>
              <Submit className={btnGhost} pending="Issuing">Issue</Submit>
            </ActionForm>
          )}
        </div>
      )}
      {canWork && wo.status === "done" && desk && (
        <ActionForm action={updateWork} className="mt-4 border-t border-cx-line pt-4">
          <input type="hidden" name="id" value={wo.id} /><input type="hidden" name="status" value="assigned" />
          <Submit className={btnGhost} pending="Saving">Reopen the work order</Submit>
        </ActionForm>
      )}
    </Section>
  );
}
