import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, btnGhost, btnPrimary, inputBase, inputCls, labelCls, linkCls } from "@/components/ui";
import { requireDesk, fleet, groupName, staffOptions } from "@/lib/transport/data";
import { wordsFor } from "@/lib/words";
import { saveBus, saveRun } from "../actions";

export const metadata = { title: "Buses and crew" };

// Buses of my route groups, and each bus's run this year: the route it drives and its regular driver and conductor.
// Day-to-day changes of crew go on the duty roster, not here.
export default async function BusesPage() {
  const t = await requireDesk();
  const w = wordsFor(t.school);
  const [f, staff] = await Promise.all([fleet(t), staffOptions(t)]);
  const writeIds = new Set(t.writeGroups.map((g) => g.id));
  const canBus = (g: number | null) => g !== null && writeIds.has(g);
  const canRoute = (rid: number) => canBus(f.routes.find((r) => r.id === rid)?.ops_unit_id ?? null);
  const name = (id: number | null) => (id ? staff.find((s) => s.id === id)?.name ?? `#${id}` : "");
  const sel = inputBase + " w-full";
  const crewOpts = (
    <>
      <option value="">None</option>
      {staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role === "transport" ? "" : ` (${s.role.replace(/_/g, " ")})`}</option>)}
    </>
  );
  const writableRoutes = f.routes.filter((r) => canRoute(r.id));
  const writableBuses = f.buses.filter((b) => canBus(b.ops_unit_id));

  return (
    <div>
      <PageHeader title="Buses and crew" sub={w(t.yearId ? "Runs are for the current school year." : "No school year is open yet, so runs cannot be set.")} />

      <Section title="Runs this year" desc="Which bus drives which route, with its regular driver and conductor." flush>
        {f.runs.length === 0 ? <Empty>No runs yet.</Empty> : (
          <ul>
            {f.runs.map((a) => {
              const bus = f.buses.find((b) => b.id === a.bus_id); const route = f.routes.find((r) => r.id === a.route_id);
              return (
                <li key={a.id} className="px-5 py-3">
                  {canRoute(a.route_id) && staff.length ? (
                    <ActionForm action={saveRun} className="grid items-end gap-2 [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
                      <input type="hidden" name="id" value={a.id} />
                      <div><label className={labelCls}>Bus</label>
                        <select required name="bus_id" defaultValue={a.bus_id} className={sel}>{f.buses.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select></div>
                      <div><label className={labelCls}>Route</label>
                        <select name="route_id" required defaultValue={a.route_id} className={sel}>{writableRoutes.map((r) => <option key={r.id} value={r.id}>{r.code} {r.name}</option>)}</select></div>
                      <div><label className={labelCls}>Driver</label><select name="driver" defaultValue={a.driver_staff_id ?? ""} className={sel}>{crewOpts}</select></div>
                      <div><label className={labelCls}>Conductor</label><select name="conductor" defaultValue={a.conductor_staff_id ?? ""} className={sel}>{crewOpts}</select></div>
                      <div><label className={labelCls}>Status</label>
                        <select name="active" defaultValue={a.is_active ? "on" : "off"} className={sel}><option value="on">Running</option><option value="off">Off</option></select></div>
                      <div><Submit className={btnGhost}>Save</Submit></div>
                    </ActionForm>
                  ) : (
                    <p className="text-[13.5px] text-cx-text-2">
                      <span className="font-medium text-cx-text">{bus?.code}</span> on {route?.code} {route?.name}, driver {name(a.driver_staff_id) || "none"}, conductor {name(a.conductor_staff_id) || "none"}
                      {!a.is_active && <>{" "}<Status tone="off">Off</Status></>}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {t.yearId && writableRoutes.length > 0 && f.buses.length > 0 && staff.length > 0 && (
          <div className="px-5 py-4">
            <p className="mb-2 text-[13px] font-medium text-cx-text">New run</p>
            <ActionForm action={saveRun} className="grid items-end gap-2 [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]" reset>
              <div><label className={labelCls}>Bus</label><select required name="bus_id" className={sel}>{writableBuses.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select></div>
              <div><label className={labelCls}>Route</label><select name="route_id" required className={sel}>{writableRoutes.map((r) => <option key={r.id} value={r.id}>{r.code} {r.name}</option>)}</select></div>
              <div><label className={labelCls}>Driver</label><select name="driver" className={sel}>{crewOpts}</select></div>
              <div><label className={labelCls}>Conductor</label><select name="conductor" className={sel}>{crewOpts}</select></div>
              <div><Submit className={btnPrimary}>Add run</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>

      <div className="mt-4">
        <Section title="Buses" flush>
          {f.buses.length === 0 ? <Empty>No buses yet. {t.writeGroups.length > 0 && <a href="#add" className={`${btnPrimary} ml-2`}>Add a bus</a>}</Empty> : (
            <ul>
              {f.buses.map((b) => (
                <li key={b.id} className="px-5 py-3">
                  {canBus(b.ops_unit_id) ? (
                    <ActionForm action={saveBus} className="grid items-end gap-2 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
                      <input type="hidden" name="id" value={b.id} />
                      <div><label className={labelCls}>Bus</label><input required name="code" defaultValue={b.code} className={sel} /></div>
                      <div><label className={labelCls}>Registration</label><input name="registration_no" defaultValue={b.registration_no ?? ""} className={sel} /></div>
                      <div><label className={labelCls}>Seats</label><input name="capacity" defaultValue={b.capacity ?? ""} inputMode="numeric" className={sel} /></div>
                      <div><label className={labelCls}>Route group</label>
                        <select required name="group" defaultValue={b.ops_unit_id ?? undefined} className={sel}>{t.writeGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
                      <div><label className={labelCls}>Status</label>
                        <select name="active" defaultValue={b.is_active ? "on" : "off"} className={sel}><option value="on">In service</option><option value="off">Off the road</option></select></div>
                      <div className="flex items-center gap-3"><Submit className={btnGhost}>Save</Submit>
                        <Link href={`/transport/records?bus=${b.id}`} className={linkCls}>Papers</Link></div>
                    </ActionForm>
                  ) : (
                    <p className="text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{b.code}</span> {b.registration_no}, {b.capacity ?? "?"} seats, {groupName(t, b.ops_unit_id)}
                      {", "}<Link href={`/transport/records?bus=${b.id}`} className={linkCls}>Papers</Link></p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {t.writeGroups.length > 0 && (
        <div id="add" className="mt-6 scroll-mt-20">
          <Section title="Add a bus">
            <ActionForm action={saveBus} className="grid items-end gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]" reset>
              <div><label className={labelCls} htmlFor="bc">Bus number</label><input id="bc" name="code" required placeholder="B5" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="br">Registration</label><input id="br" name="registration_no" placeholder="MH 12 AB 1234" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="bs">Seats</label><input id="bs" name="capacity" inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="bg">Route group</label>
                <select required id="bg" name="group" className={inputCls}>{t.writeGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
              <div><Submit className={btnPrimary}>Add bus</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
