/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, btnGhost, btnPrimary, inputBase, inputCls, labelCls, linkCls } from "@/components/ui";
import { requireDesk, fleet, hhmm, osm, type StopRow } from "@/lib/transport/data";
import { deleteStop, moveStop, saveRoute, saveStop } from "../../actions";
import { Btn } from "../../_ui/forms";

export const metadata = { title: "Route" };

export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await requireDesk();
  const id = Number((await params).id);
  const f = await fleet(t);
  const r = f.routes.find((x) => x.id === id);
  if (!r) notFound();
  const write = t.writeGroups.some((g) => g.id === r.ops_unit_id);
  const [{ data: stopRows }, { data: counts }] = await Promise.all([
    t.ldb.schema("ops").from("route_stop").select("id, route_id, seq, name, landmark, lat, lng, sched_am, sched_pm, geofence_m, cum_distance_m").eq("route_id", id).order("seq"),
    t.yearId ? t.ldb.schema("ops").from("student_transport").select("pickup_stop_id, drop_stop_id").eq("route_id", id).eq("academic_year_id", t.yearId).eq("is_active", true) : Promise.resolve({ data: [] }),
  ]);
  const stops = (stopRows ?? []) as StopRow[];
  const up = (s: number) => (counts ?? []).filter((c: any) => c.pickup_stop_id === s).length;
  const down = (s: number) => (counts ?? []).filter((c: any) => c.drop_stop_id === s).length;
  const km = stops.length ? (stops[stops.length - 1].cum_distance_m / 1000).toFixed(1) : "0";
  const small = inputBase + " w-full";

  return (
    <div>
      <PageHeader title={`${r.code} ${r.name}`} sub={`${stops.length} stops · about ${km} km straight-line · morning runs top to bottom, afternoon bottom to top`}>
        <Link href="/transport/routes" className={btnGhost}>All routes</Link>
      </PageHeader>

      {write && (
        <Section title="Route details">
          <ActionForm action={saveRoute} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input type="hidden" name="id" value={r.id} />
            <div><label className={labelCls} htmlFor="code">Code</label><input id="code" name="code" defaultValue={r.code} required className={inputCls} /></div>
            <div className="lg:col-span-2"><label className={labelCls} htmlFor="name">Name</label><input id="name" name="name" defaultValue={r.name} required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="group">Route group</label>
              <select id="group" name="group" defaultValue={r.ops_unit_id ?? undefined} className={inputCls}>{t.writeGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="annual_fee">Fee a year (₹)</label><input id="annual_fee" name="annual_fee" defaultValue={r.annual_fee ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="active">Status</label>
              <select id="active" name="active" defaultValue={r.is_active ? "on" : "off"} className={inputCls}><option value="on">Running</option><option value="off">Switched off</option></select></div>
            <div className="sm:col-span-2 lg:col-span-6"><label className={labelCls} htmlFor="notes">Notes</label><input id="notes" name="notes" defaultValue={r.notes ?? ""} maxLength={300} className={inputCls} /></div>
            <div><Submit className={btnPrimary}>Save route</Submit></div>
          </ActionForm>
        </Section>
      )}

      <div className="mt-4">
        <Section title="Stops" desc="Times are the timetable (morning pickup, afternoon drop). The radius is how close the bus must come to count as arrived." flush>
          {stops.length === 0 ? <Empty>No stops yet.</Empty> : (
            <ul className="divide-y divide-cx-line">
              {stops.map((s, i) => (
                <li key={s.id} className="px-5 py-3">
                  {write ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <ActionForm action={saveStop} className="grid flex-1 gap-2 [grid-template-columns:repeat(auto-fit,minmax(110px,1fr))]">
                        <input type="hidden" name="id" value={s.id} /><input type="hidden" name="route_id" value={r.id} />
                        <div className="[grid-column:span_2]"><label className={labelCls}>{s.seq}. Stop</label><input name="name" defaultValue={s.name} required className={small} /></div>
                        <div><label className={labelCls}>Landmark</label><input name="landmark" defaultValue={s.landmark ?? ""} className={small} /></div>
                        <div><label className={labelCls}>Latitude</label><input name="lat" defaultValue={s.lat} className={small} /></div>
                        <div><label className={labelCls}>Longitude</label><input name="lng" defaultValue={s.lng} className={small} /></div>
                        <div><label className={labelCls}>Morning</label><input name="am" type="time" defaultValue={hhmm(s.sched_am)} className={small} /></div>
                        <div><label className={labelCls}>Afternoon</label><input name="pm" type="time" defaultValue={hhmm(s.sched_pm)} className={small} /></div>
                        <div><label className={labelCls}>Radius (m)</label><input name="geofence" defaultValue={s.geofence_m} inputMode="numeric" className={small} /></div>
                        <div className="self-end"><Submit className={btnGhost}>Save</Submit></div>
                      </ActionForm>
                      <div className="flex items-center gap-1 pb-0.5">
                        {i > 0 && <Btn action={moveStop} fields={{ id: s.id, dir: "up" }} label="Up" />}
                        {i < stops.length - 1 && <Btn action={moveStop} fields={{ id: s.id, dir: "down" }} label="Down" />}
                        <Btn action={deleteStop} fields={{ id: s.id }} label="Remove" quiet confirm={`Remove the stop ${s.name}?`} />
                      </div>
                    </div>
                  ) : (
                    <p className="text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{s.seq}. {s.name}</span> {s.landmark && `· ${s.landmark}`} · {hhmm(s.sched_am)} / {hhmm(s.sched_pm)}</p>
                  )}
                  <p className="mt-1 text-[12.5px] text-cx-muted">
                    {up(s.id)} board here in the morning · {down(s.id)} get off here in the afternoon · {(s.cum_distance_m / 1000).toFixed(1)} km from the first stop ·{" "}
                    <a href={osm(s.lat, s.lng)} target="_blank" rel="noreferrer" className={linkCls}>map</a>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {write && (
        <div className="mt-4">
          <Section title="Add a stop" desc="Added at the end; move it up into place. Paste &quot;lat, lng&quot; from a map into Latitude if you like.">
            <ActionForm action={saveStop} className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]" reset>
              <input type="hidden" name="route_id" value={r.id} />
              <div><label className={labelCls} htmlFor="sn">Stop</label><input id="sn" name="name" required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sl">Landmark</label><input id="sl" name="landmark" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sla">Latitude</label><input id="sla" name="lat" required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="slo">Longitude</label><input id="slo" name="lng" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sam">Morning</label><input id="sam" name="am" type="time" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="spm">Afternoon</label><input id="spm" name="pm" type="time" className={inputCls} /></div>
              <div className="self-end"><Submit className={btnPrimary}>Add stop</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
