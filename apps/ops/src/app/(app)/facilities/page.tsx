import Link from "next/link";
import { requireArea, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { FacilityTabs } from "@/lib/facilities/tabs";
import { FACILITY_KINDS, EQUIPMENT, kindLabel } from "@/lib/facilities/labels";
import { saveFacility, importExamRooms } from "./actions";

export const metadata = { title: "Rooms and equipment" };

type Fac = { id: number; zone_unit_id: number; name: string; code: string | null; kind: string; building: string | null; floor: string | null; capacity: number | null;
  bookable: boolean; needs_approval: boolean; exam_room_id: number | null; features: string | null; active: boolean; is_equipment: boolean; open_from: string | null; open_to: string | null };

// The facilities register: every room, lab and hall, by zone. Zone heads add and change rooms; teachers book them from CampusTwin.
export default async function Facilities({ searchParams }: { searchParams: Promise<{ zone?: string; edit?: string; all?: string }> }) {
  const ctx = await requireArea("facilities");
  const sp = await searchParams;
  const zones = unitsOf(ctx, "facility_zone");
  const headZones = ctx.readOnly ? [] : zones.filter((z) => z.myRole === "head");
  const desk = !ctx.readOnly && zones.some((z) => z.myRole !== "viewer");
  const zoneId = Number(sp.zone) || 0;
  const { data } = await loose(ctx.db).schema("ops").from("facility")
    .select("id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, exam_room_id, features, active, is_equipment, open_from, open_to").order("name").limit(2000);
  const mineZones = new Set(zones.map((z) => z.id));
  const all = ((data ?? []) as Fac[]).filter((r) => mineZones.has(r.zone_unit_id));
  const rows = all.filter((r) => (!zoneId || r.zone_unit_id === zoneId) && (sp.all || r.active));
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const editing = all.find((r) => r.id === Number(sp.edit) && headZones.some((z) => z.id === r.zone_unit_id));
  const q = (extra: Record<string, string>) => "?" + new URLSearchParams({ ...(zoneId ? { zone: String(zoneId) } : {}), ...(sp.all ? { all: "1" } : {}), ...extra }).toString();

  return (
    <>
      <PageHeader title="Rooms and equipment" sub="Halls marked “needs approval” wait for the facilities desk." />
      <FacilityTabs desk={desk} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush title={`${rows.length} in the register`} right={
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {zones.length > 1 && <form className="flex items-center gap-2"><select name="zone" defaultValue={zoneId || ""} className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]" aria-label="Zone">
              <option value="">All zones</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
              <button className={btnGhost} type="submit">Show</button></form>}
            <Link className={linkCls} href={sp.all ? (zoneId ? `?zone=${zoneId}` : "/facilities") : q({ all: "1" })}>{sp.all ? "Hide closed" : "Show closed"}</Link>
          </div>}>
          {rows.length ? (
            <Table head={[{ label: "Room" }, { label: "Kind" }, { label: "Where" }, { label: "Seats", right: true }, { label: "Booking" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="font-medium text-cx-text">{r.name}</span>{r.code ? <span className="text-cx-muted"> · {r.code}</span> : null}
                    {r.features && <span className="block text-[12px] text-cx-muted">{r.features}</span>}</td>
                  <td className={td}>{r.is_equipment ? EQUIPMENT[1] : kindLabel(r.kind)}{r.exam_room_id ? <span className="block text-[12px] text-cx-muted">also an exam room</span> : null}</td>
                  <td className={td}>{[r.building, r.floor && `floor ${r.floor}`].filter(Boolean).join(", ")}{zones.length > 1 && <span className="block text-[12px] text-cx-muted">{zoneName.get(r.zone_unit_id)}</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.capacity ?? ""}</td>
                  <td className={td}>{!r.active ? <Status tone="off">Closed</Status> : !r.bookable ? <Status tone="off">Not bookable</Status> : r.needs_approval ? <Status tone="warn">Needs approval</Status> : <Status tone="ok">Book directly</Status>}{r.open_from && <span className="block text-[12px] text-cx-muted">{r.open_from.slice(0, 5)} to {r.open_to?.slice(0, 5)}</span>}</td>
                  <td className={`${td} text-right`}>{headZones.some((z) => z.id === r.zone_unit_id) && <Link className={linkCls} href={q({ edit: String(r.id) })}>Edit</Link>}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{headZones.length ? "No rooms yet. Add one, or bring in the exam rooms." : "No rooms in your zones yet."}</Empty>}
        </Section>
        {headZones.length > 0 && (
          <div className="space-y-4">
            <Section title={editing ? `Edit ${editing.name}` : "Add a room or equipment"}>
              <ActionForm action={saveFacility} className="space-y-3" reset={!editing} key={editing?.id ?? "new"}>
                {editing && <input type="hidden" name="id" value={editing.id} />}
                <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={120} defaultValue={editing?.name} className={inputCls} placeholder="Room 204, Main Hall" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label htmlFor="kind" className={labelCls}>Kind</label><select id="kind" name="kind" defaultValue={editing?.is_equipment ? EQUIPMENT[0] : editing?.kind ?? "classroom"} className={inputCls}>{[...FACILITY_KINDS, EQUIPMENT].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                  <div><label htmlFor="capacity" className={labelCls}>Seats</label><input id="capacity" name="capacity" inputMode="numeric" defaultValue={editing?.capacity ?? ""} className={inputCls} /></div>
                </div>
                <div><label htmlFor="zone" className={labelCls}>Zone</label><select required id="zone" name="zone" defaultValue={editing?.zone_unit_id ?? headZones[0].id} className={inputCls}>{headZones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>
                <div className="grid grid-cols-[1fr_80px] gap-2">
                  <div><label htmlFor="building" className={labelCls}>Building</label><input id="building" name="building" maxLength={120} defaultValue={editing?.building ?? ""} className={inputCls} /></div>
                  <div><label htmlFor="floor" className={labelCls}>Floor</label><input id="floor" name="floor" maxLength={30} defaultValue={editing?.floor ?? ""} className={inputCls} /></div>
                </div>
                <div><label htmlFor="code" className={labelCls}>Short code (optional)</label><input id="code" name="code" maxLength={30} defaultValue={editing?.code ?? ""} className={inputCls} /></div>
                <div><label htmlFor="features" className={labelCls}>Has</label><input id="features" name="features" maxLength={500} defaultValue={editing?.features ?? ""} className={inputCls} placeholder="Projector, AC, sound system" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label htmlFor="open_from" className={labelCls}>Open from (optional)</label><input id="open_from" name="open_from" type="time" defaultValue={editing?.open_from?.slice(0, 5) ?? ""} className={inputCls} /></div>
                  <div><label htmlFor="open_to" className={labelCls}>Open to</label><input id="open_to" name="open_to" type="time" defaultValue={editing?.open_to?.slice(0, 5) ?? ""} className={inputCls} /></div>
                </div>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="bookable" defaultChecked={editing ? editing.bookable : true} /> Staff can book it</label>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="needs_approval" defaultChecked={editing?.needs_approval ?? false} /> Bookings need approval (halls)</label>
                {editing && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="active" value="off" defaultChecked={!editing.active} /> Closed (kept for history)</label>}
                <div className="flex gap-2"><Submit className={`${btnPrimary} flex-1`} pending="Saving">{editing ? "Save" : "Add"}</Submit>{editing && <Link href={zoneId ? `?zone=${zoneId}` : "/facilities"} className={btnGhost}>Cancel</Link>}</div>
              </ActionForm>
            </Section>
            <Section title="Exam rooms" desc="Add rooms set up for exam seating in one step.">
              <ActionForm action={importExamRooms} className="flex gap-2">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Zone <select required name="zone" aria-label="Zone" className={inputCls} defaultValue={headZones[0].id}>{headZones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
                <Submit className={btnGhost} pending="Adding">Add them</Submit>
              </ActionForm>
            </Section>
          </div>
        )}
      </div>
    </>
  );
}
