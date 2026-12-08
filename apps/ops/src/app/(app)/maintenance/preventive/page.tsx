import Link from "next/link";
import { requireArea, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { CATEGORIES, catLabel } from "@/lib/facilities/labels";
import { savePm, deletePm, runPmNow } from "../actions";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Preventive maintenance" };

type Pm = { id: number; unit_id: number; title: string; category: string; every_n: number; every_unit: string; next_due: string; lead_days: number; vendor: string | null;
  assignee_staff_id: number | null; asset_id: number | null; facility_id: number | null; active: boolean; last_generated_on: string | null;
  assignee: { full_name: string } | null; asset: { code: string; name: string } | null; facility: { name: string } | null };

const every = (n: number, u: string) => (n === 1 ? { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[u] ?? u : `Every ${n} ${u}s`);

// Preventive schedules: each makes a work order on its due date (nightly, or now with "Make due work orders").
export default async function Preventive({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const ctx = await requireArea("facilities");
  const sp = await searchParams;
  const zones = unitsOf(ctx, "facility_zone");
  const headZones = ctx.readOnly ? [] : zones.filter((z) => z.myRole === "head");
  const db = loose(ctx.db);
  const [{ data }, staffRes, facRes, assetRes] = await Promise.all([
    withPeople(db, db.schema("ops").from("pm_schedule").select("id, unit_id, title, category, every_n, every_unit, next_due, lead_days, vendor, assignee_staff_id, asset_id, facility_id, active, last_generated_on, asset:asset!asset_id(code, name), facility:facility!facility_id(name)").order("next_due").limit(1000), [staffLink("assignee_staff_id", "assignee")]),
    headZones.length ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    headZones.length ? db.schema("ops").from("facility").select("id, name").eq("active", true).order("name").limit(2000) : Promise.resolve({ data: [] }),
    headZones.length ? db.schema("ops").from("asset").select("id, code, name").not("status", "in", "(written_off,disposed,lost)").order("code").limit(3000) : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as Pm[];
  const edit = rows.find((r) => r.id === Number(sp.edit) && headZones.some((z) => z.id === r.unit_id));
  const today = todayIST();

  return (
    <>
      <PageHeader title="Preventive maintenance" sub="Regular jobs (AC filters, generator service, fire extinguisher checks). A work order is made on each due date and the technician is told.">
        {headZones.length > 0 && <ActionForm action={runPmNow}><Submit className={btnGhost} pending="Working">Make due work orders now</Submit></ActionForm>}
      </PageHeader>
      <MaintenanceTabs />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush title={`${rows.length} schedule${rows.length === 1 ? "" : "s"}`}>
          {rows.length ? (
            <Table head={[{ label: "Job" }, { label: "How often" }, { label: "Next due" }, { label: "Who" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="font-medium text-cx-text">{r.title}</span>
                    <span className="block text-[12px] text-cx-muted">{catLabel(r.category)}{r.asset ? ` · ${r.asset.code} ${r.asset.name}` : ""}{r.facility ? ` · ${r.facility.name}` : ""}</span></td>
                  <td className={td}>{every(r.every_n, r.every_unit)}{r.lead_days ? <span className="block text-[12px] text-cx-muted">made {r.lead_days} days early</span> : null}</td>
                  <td className={td}>{!r.active ? <Status tone="off">Paused</Status> : <Status tone={r.next_due <= today ? "warn" : "ok"}>{fmtDate(r.next_due)}</Status>}</td>
                  <td className={td}>{r.assignee?.full_name ?? ""}{r.vendor ? <span className="block text-[12px] text-cx-muted">{r.vendor}</span> : null}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{headZones.some((z) => z.id === r.unit_id) && <>
                    <Link className={linkCls} href={`?edit=${r.id}`}>Edit</Link>
                    <ActionForm action={deletePm} className="ml-3 inline"><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                  </>}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No schedules yet.</Empty>}
        </Section>
        {headZones.length > 0 && (
          <Section title={edit ? "Edit schedule" : "Add a schedule"}>
            <ActionForm action={savePm} className="space-y-3" reset={!edit} key={edit?.id ?? "new"}>
              {edit && <input type="hidden" name="id" value={edit.id} />}
              <div><label htmlFor="title" className={labelCls}>Job</label><input id="title" name="title" required maxLength={160} defaultValue={edit?.title} className={inputCls} placeholder="Clean AC filters" /></div>
              <div><label htmlFor="category" className={labelCls}>Kind</label><select required id="category" name="category" defaultValue={edit?.category ?? "ac"} className={inputCls}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="grid grid-cols-[70px_1fr] gap-2">
                <div><label htmlFor="every_n" className={labelCls}>Every</label><input id="every_n" name="every_n" inputMode="numeric" required defaultValue={edit?.every_n ?? 1} className={inputCls} /></div>
                <div><label htmlFor="every_unit" className={labelCls}>&nbsp;</label><select id="every_unit" name="every_unit" defaultValue={edit?.every_unit ?? "month"} className={inputCls}>
                  <option value="day">day(s)</option><option value="week">week(s)</option><option value="month">month(s)</option><option value="year">year(s)</option></select></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="next_due" className={labelCls}>Next due</label><input id="next_due" name="next_due" type="date" required defaultValue={edit?.next_due ?? today} className={inputCls} /></div>
                <div><label htmlFor="lead_days" className={labelCls}>Days early</label><input id="lead_days" name="lead_days" inputMode="numeric" defaultValue={edit?.lead_days ?? 0} className={inputCls} /></div>
              </div>
              <div><label htmlFor="zone" className={labelCls}>Zone</label><select id="zone" name="zone" defaultValue={edit?.unit_id ?? headZones[0].id} className={inputCls}>{headZones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>
              <div><label htmlFor="asset" className={labelCls}>Asset (optional)</label><select id="asset" name="asset" defaultValue={edit?.asset_id ?? ""} className={inputCls}><option value="">None</option>{((assetRes.data ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
              <div><label htmlFor="facility" className={labelCls}>Room (optional)</label><select id="facility" name="facility" defaultValue={edit?.facility_id ?? ""} className={inputCls}><option value="">None</option>{((facRes.data ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
              <div><label htmlFor="assignee" className={labelCls}>Technician</label><select id="assignee" name="assignee" defaultValue={edit?.assignee_staff_id ?? ""} className={inputCls}><option value="">Assign each time</option>{((staffRes.data ?? []) as { id: number; full_name: string }[]).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
              <div><label htmlFor="vendor" className={labelCls}>Vendor (AMC, optional)</label><input id="vendor" name="vendor" maxLength={160} defaultValue={edit?.vendor ?? ""} className={inputCls} /></div>
              {edit && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="active" value="off" defaultChecked={!edit.active} /> Paused</label>}
              <div className="flex gap-2"><Submit className={`${btnPrimary} flex-1`} pending="Saving">{edit ? "Save" : "Add"}</Submit>{edit && <Link className={btnGhost} href="/maintenance/preventive">Cancel</Link>}</div>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
