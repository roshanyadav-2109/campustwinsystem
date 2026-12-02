import Link from "next/link";
import { getOpsCtx, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { CATEGORIES, PRIORITIES, WO_STATUS, OPEN_WO, catLabel, prioLabel, prioTone, dueIn, fmtWhen } from "@/lib/facilities/labels";
import { createWork, updateWork } from "../actions";
import { ActBtn } from "@/lib/library/buttons";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Work orders" };

type Wo = { id: number; title: string; status: string; priority: string; category: string; due_at: string | null; finished_at: string | null; request_id: number | null; pm_schedule_id: number | null;
  vendor: string | null; assignee_staff_id: number | null; assignee: { full_name: string } | null; facility: { name: string } | null; asset: { code: string; name: string } | null };

const SHOW: [string, string][] = [["mine", "Mine"], ["open", "All open"], ["unassigned", "Not assigned"], ["done", "Done"], ["all", "All"]];

// Work orders: a technician's own list first; the zone's staff see every work order of their zones.
export default async function WorkOrders({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await getOpsCtx();
  const sp = await searchParams;
  const zones = unitsOf(ctx, "facility_zone");
  const deskZones = ctx.readOnly ? [] : zones.filter((z) => z.myRole !== "viewer");
  const show = SHOW.some(([k]) => k === sp.show) ? sp.show! : zones.length ? "open" : "mine";
  const db = loose(ctx.db);
  let q = db.schema("ops").from("work_order").select("id, title, status, priority, category, due_at, finished_at, request_id, pm_schedule_id, vendor, assignee_staff_id, facility:facility!facility_id(name), asset:asset!asset_id(code, name)");
  if (show === "mine") q = q.eq("assignee_staff_id", ctx.staff.id).in("status", OPEN_WO);
  else if (show === "open") q = q.in("status", OPEN_WO);
  else if (show === "unassigned") q = q.eq("status", "open");
  else if (show === "done") q = q.eq("status", "done");
  q = show === "done" || show === "all" ? q.order("id", { ascending: false }) : q.order("due_at", { ascending: true, nullsFirst: false });
  const [{ data }, staffRes, facRes, assetRes] = await Promise.all([
    withPeople(db, q.limit(300), [staffLink("assignee_staff_id", "assignee")]),
    deskZones.length ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    deskZones.length ? db.schema("ops").from("facility").select("id, name").eq("active", true).order("name").limit(2000) : Promise.resolve({ data: [] }),
    deskZones.length ? db.schema("ops").from("asset").select("id, code, name").not("status", "in", "(written_off,disposed,lost)").order("code").limit(3000) : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as Wo[];

  return (
    <>
      <PageHeader title="Work orders" sub="Repairs from requests, preventive jobs, and work orders made here. The technician updates progress and draws parts from the store." />
      {zones.length > 0 && <MaintenanceTabs />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush title={`${rows.length} work order${rows.length === 1 ? "" : "s"}`} right={
          <div className="flex flex-wrap gap-1 text-[13px]">{SHOW.filter(([k]) => zones.length || k === "mine" || k === "done").map(([k, l]) => (
            <Link key={k} href={`?show=${k}`} className={`rounded-md px-2 py-1 ${show === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>))}</div>}>
          {rows.length ? (
            <Table head={[{ label: "#" }, { label: "Work" }, { label: "Who" }, { label: "Priority" }, { label: "Status" }, { label: "Due" }, { label: "" }]}>
              {rows.map((w) => (
                <tr key={w.id}>
                  <td className={`${td} tabular-nums text-cx-muted`}>{w.id}</td>
                  <td className={td}><Link href={w.request_id ? `/maintenance/${w.request_id}` : `/maintenance/work/${w.id}`} className="font-medium text-cx-text hover:underline">{w.title}</Link>
                    <span className="block text-[12px] text-cx-muted">{catLabel(w.category)}{w.facility ? ` · ${w.facility.name}` : ""}{w.asset ? ` · ${w.asset.code}` : ""}{w.pm_schedule_id ? " · preventive" : ""}</span></td>
                  <td className={td}>{w.assignee?.full_name ?? ""}{w.vendor ? <span className="block text-[12px] text-cx-muted">{w.vendor}</span> : null}</td>
                  <td className={td}><Status tone={prioTone(w.priority)}>{prioLabel(w.priority)}</Status></td>
                  <td className={td}><Status tone={w.status === "done" ? "ok" : w.status === "cancelled" ? "off" : "warn"}>{WO_STATUS[w.status]}</Status></td>
                  <td className={`${td} whitespace-nowrap`}>{OPEN_WO.includes(w.status) ? dueIn(w.due_at) : fmtWhen(w.finished_at)}</td>
                  {/* the technician's own work: start and finish from the list, no page to open (notes and costs stay on the work order) */}
                  <td className={`${td} whitespace-nowrap text-right`}>{!ctx.readOnly && w.assignee_staff_id === ctx.staff.id && (
                    w.status === "in_progress" ? <ActBtn action={updateWork} fields={{ id: w.id, status: "done" }} label="Done" />
                      : w.status === "assigned" || w.status === "on_hold" ? <ActBtn action={updateWork} fields={{ id: w.id, status: "in_progress" }} label="Start" /> : null)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{show === "mine" ? "Nothing assigned to you." : "None."}</Empty>}
        </Section>
        {deskZones.length > 0 && (
          <Section title="New work order" desc="For work nobody reported: an inspection, a shifting job.">
            <ActionForm action={createWork} className="space-y-3">
              <div><label htmlFor="title" className={labelCls}>Work</label><input id="title" name="title" required maxLength={200} className={inputCls} /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="category" className={labelCls}>Kind</label><select id="category" name="category" className={inputCls}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                <div><label htmlFor="priority" className={labelCls}>Priority</label><select id="priority" name="priority" defaultValue="normal" className={inputCls}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              </div>
              {deskZones.length > 1 && <div><label htmlFor="zone" className={labelCls}>Zone</label><select id="zone" name="zone" className={inputCls}>{deskZones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>}
              {deskZones.length === 1 && <input type="hidden" name="zone" value={deskZones[0].id} />}
              <div><label htmlFor="facility" className={labelCls}>Room (optional)</label><select id="facility" name="facility" defaultValue="" className={inputCls}><option value="">None</option>{((facRes.data ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
              <div><label htmlFor="asset" className={labelCls}>Asset (optional)</label><select id="asset" name="asset" defaultValue="" className={inputCls}><option value="">None</option>{((assetRes.data ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
              <div><label htmlFor="assignee" className={labelCls}>Technician</label><select id="assignee" name="assignee" defaultValue="" className={inputCls}><option value="">Not yet</option>{((staffRes.data ?? []) as { id: number; full_name: string }[]).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
              <div><label htmlFor="vendor" className={labelCls}>Vendor (optional)</label><input id="vendor" name="vendor" maxLength={160} className={inputCls} /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="due_day" className={labelCls}>Due (optional)</label><input id="due_day" name="due_day" type="date" className={inputCls} /></div>
                <div><label htmlFor="due_time" className={labelCls}>Time</label><input id="due_time" name="due_time" type="time" className={inputCls} /></div>
              </div>
              <div><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={1000} className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Creating">Create</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
