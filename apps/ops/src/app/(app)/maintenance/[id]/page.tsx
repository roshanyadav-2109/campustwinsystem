import Link from "next/link";
import { notFound } from "next/navigation";
import { getOpsCtx, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";
import { PageHeader, Section, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { drawItems, WorkPanel, type WorkOrder, type Part } from "@/lib/facilities/work-panel";
import { CATEGORIES, PRIORITIES, REQ_STATUS, OPEN_REQ, catLabel, prioLabel, prioTone, reqTone, dueIn, fmtWhen } from "@/lib/facilities/labels";
import { assignWork, triage, closeRequest } from "../actions";
import { PhotoUpload } from "../photo";
import { withPeople, staffLink, studentLink } from "@/lib/attach-people";

export const metadata = { title: "Maintenance request" };

const WO_COLS = "id, title, status, priority, category, unit_id, request_id, pm_schedule_id, assignee_staff_id, vendor, due_at, started_at, finished_at, labour_cost, vendor_cost, notes";

// One request: what, where, who reported it, its story; assign, change priority, follow the work order, close.
export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOpsCtx();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = loose(ctx.db);
  const { data: r } = await withPeople(db, db.schema("ops").from("maintenance_request")
    .select("id, unit_id, hostel_unit_id, title, description, category, priority, status, location, photo_path, created_at, sla_due_at, done_at, closed_at, raised_staff_id, raised_student_id, facility:facility!facility_id(name), asset:asset!asset_id(id, code, name)")
    .eq("id", id).maybeSingle(), [staffLink("raised_staff_id", "raised_staff"), studentLink("raised_student_id", "raised_student")]);
  if (!r) notFound();
  const zones = unitsOf(ctx, "facility_zone");
  const zone = ctx.units.find((u) => u.id === r.unit_id);
  const desk = !ctx.readOnly && !!zone && zone.myRole !== "viewer";
  const [{ data: wos }, { data: log }, staffRes, photo] = await Promise.all([
    withPeople(db, db.schema("ops").from("work_order").select(WO_COLS).eq("request_id", id).order("id"), [staffLink("assignee_staff_id", "assignee")]),
    db.schema("ops").from("maintenance_log").select("at, action, note, by_name").eq("request_id", id).order("at"),
    desk ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    r.photo_path && storageReady() ? presignGetNamed(r.photo_path, `request-${id}.${String(r.photo_path).split(".").pop()}`).catch(() => null) : Promise.resolve(null),
  ]);
  const live = ((wos ?? []) as WorkOrder[]).find((w) => w.status !== "cancelled") ?? null;
  const canWork = !!live && !ctx.readOnly && (desk || live.assignee_staff_id === ctx.staff.id);
  const [{ data: parts }, itemsRes] = await Promise.all([
    live ? db.schema("ops").from("work_order_part").select("id, qty, at, item:item_id(name, unit)").eq("work_order_id", live.id).order("at") : Promise.resolve({ data: [] }),
    canWork ? db.rpc("opsg_draw_items", { p_for: null, p_wo: live!.id }) : Promise.resolve({ data: [] }),
  ]);
  const staff = (staffRes.data ?? []) as { id: number; full_name: string }[];
  const open = OPEN_REQ.includes(r.status);

  return (
    <>
      <PageHeader title={`#${r.id} ${r.title}`} sub={<>{catLabel(r.category)} · {r.facility?.name ?? r.location ?? ""}{zone ? ` · ${zone.name}` : ""}</>}>
        <Status tone={prioTone(r.priority)}>{prioLabel(r.priority)}</Status>
        <Status tone={reqTone(r.status, r.sla_due_at)}>{REQ_STATUS[r.status]}{open ? ` · fix ${dueIn(r.sla_due_at)}` : ""}</Status>
      </PageHeader>
      <MaintenanceTabs />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Section title="The problem">
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-[13.5px]">
              <dt className="text-cx-muted">Reported by</dt><dd>{r.raised_staff?.full_name ?? r.raised_student?.full_name ?? "Someone at the campus"}{r.raised_student ? " (hostel student)" : ""} · {fmtWhen(r.created_at)}</dd>
              <dt className="text-cx-muted">Where</dt><dd>{[r.facility?.name, r.location].filter(Boolean).join(", ") || "Not given"}</dd>
              {r.asset && <><dt className="text-cx-muted">Asset</dt><dd><Link className={linkCls} href={`/assets/${r.asset.id}`}>{r.asset.code} {r.asset.name}</Link></dd></>}
              <dt className="text-cx-muted">Fix by</dt><dd>{fmtWhen(r.sla_due_at)}</dd>
              {r.description && <><dt className="text-cx-muted">Detail</dt><dd className="whitespace-pre-line">{r.description}</dd></>}
            </dl>
            {photo && <a href={photo} target="_blank" rel="noreferrer" className={`${linkCls} mt-3 inline-block text-[13px]`}>Open the photo</a>}
            {desk && open && <div className="mt-3"><PhotoUpload requestId={r.id} has={!!r.photo_path} /></div>}
          </Section>
          {live ? <WorkPanel wo={live} parts={(parts ?? []) as Part[]} items={drawItems(itemsRes.data)} canWork={canWork} desk={desk} />
            : <Section><p className="text-[13.5px] text-cx-muted">No one is assigned yet.</p></Section>}
          <Section title="History" flush>
            <ul className="divide-y divide-cx-line text-[13px]">
              {((log ?? []) as { at: string; action: string; note: string | null; by_name: string | null }[]).map((l, i) => (
                <li key={i} className="flex gap-3 px-5 py-2"><span className="w-32 shrink-0 text-cx-muted">{fmtWhen(l.at)}</span>
                  <span className="text-cx-text-2"><b className="font-medium text-cx-text">{l.action}</b>{l.by_name ? ` · ${l.by_name}` : ""}{l.note ? <span className="block">{l.note}</span> : null}</span></li>
              ))}
            </ul>
          </Section>
        </div>
        {desk && (
          <div className="space-y-4">
            {r.status !== "closed" && r.status !== "cancelled" && (
              <Section title={live ? "Re-assign" : "Assign"}>
                <ActionForm action={assignWork} className="space-y-3">
                  <input type="hidden" name="id" value={r.id} />
                  <div><label htmlFor="assignee" className={labelCls}>Technician</label><select id="assignee" name="assignee" defaultValue={live?.assignee_staff_id ?? ""} className={inputCls}>
                    <option value="">None (vendor only)</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
                  <div><label htmlFor="vendor" className={labelCls}>Outside vendor (optional)</label><input id="vendor" name="vendor" maxLength={160} defaultValue={live?.vendor ?? ""} className={inputCls} /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label htmlFor="due_day" className={labelCls}>Fix by (optional)</label><input id="due_day" name="due_day" type="date" className={inputCls} /></div>
                    <div><label htmlFor="due_time" className={labelCls}>Time</label><input id="due_time" name="due_time" type="time" className={inputCls} /></div>
                  </div>
                  <div><label htmlFor="note" className={labelCls}>Note for the technician</label><input id="note" name="note" maxLength={1000} className={inputCls} /></div>
                  <Submit className={`${btnPrimary} w-full`} pending="Assigning">{live ? "Save" : "Assign"}</Submit>
                </ActionForm>
              </Section>
            )}
            {open && (
              <Section title="Priority and kind">
                <ActionForm action={triage} className="space-y-3">
                  <input type="hidden" name="id" value={r.id} />
                  <div className="grid grid-cols-2 gap-2">
                    <div><label htmlFor="priority" className={labelCls}>Priority</label><select required id="priority" name="priority" defaultValue={r.priority} className={inputCls}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                    <div><label htmlFor="category" className={labelCls}>Kind</label><select required id="category" name="category" defaultValue={r.category} className={inputCls}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                  </div>
                  {zones.length > 1 && <div><label htmlFor="zone" className={labelCls}>Zone</label><select id="zone" name="zone" defaultValue={r.unit_id} className={inputCls}>{zones.filter((z) => z.myRole !== "viewer").map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>}
                  <Submit className={btnGhost} pending="Saving">Save</Submit>
                </ActionForm>
              </Section>
            )}
            {r.status !== "closed" && r.status !== "cancelled" && (
              <Section title="Close" desc={r.status === "done" ? "Usually the person who reported it confirms. Close it here if they have not." : "Closing without the work done needs a reason (a duplicate, nothing wrong)."}>
                <ActionForm action={closeRequest} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="close" />
                  <input name="note" maxLength={1000} placeholder={r.status === "done" ? "Note (optional)" : "Reason"} aria-label="Reason" className={`${inputBase} min-w-0 flex-1`} />
                  <Submit className={btnGhost} pending="Closing">Close</Submit>
                </ActionForm>
              </Section>
            )}
            {(r.status === "closed" || r.status === "done") && (
              <Section title="Not fixed?">
                <ActionForm action={closeRequest} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="reopen" />
                  <input name="note" maxLength={1000} placeholder="What is still wrong" aria-label="What is still wrong" className={`${inputBase} min-w-0 flex-1`} />
                  <Submit className={btnGhost} pending="Saving">Reopen</Submit>
                </ActionForm>
              </Section>
            )}
          </div>
        )}
      </div>
    </>
  );
}
