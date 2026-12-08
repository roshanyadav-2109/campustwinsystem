/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, btnGhost, btnPrimary, inputBase, inputCls, labelCls, linkCls } from "@/components/ui";
import { requireDesk, fleet, ageSec, mins, osm } from "@/lib/transport/data";
import { fmtTime } from "@/lib/format";
import { addTracker, removeTracker, rotateTracker, setTracker } from "../actions";
import { Btn } from "../_ui/forms";
import { SecretForm } from "../_ui/tracker-secret";

export const metadata = { title: "GPS trackers" };

// Optional GPS trackers fixed in buses. The conductor's phone stays the default; a tracker sends positions on its own
// to /api/gps with its secret. Heads of transport and heads of a route group manage them (0317 ops_bus_device_*).
export default async function DevicesPage() {
  const t = await requireDesk();
  if (!t.headGroups.length) redirect("/transport");
  const f = await fleet(t);
  const mine = f.buses.filter((b) => t.head || (b.ops_unit_id !== null && t.headGroups.includes(b.ops_unit_id)));
  const { data } = await t.ldb.schema("ops").from("bus_device")
    .select("id, bus_id, name, token_hint, active, auto_trip, last_seen_at, last_ping_at, last_lat, last_lng, total_pings, created_at").order("created_at");
  const devices = ((data ?? []) as any[]).filter((d) => f.buses.some((b) => b.id === d.bus_id));
  const host = (await headers()).get("host") ?? "ops.campustwin.org";
  const url = `https://${host}/api/gps`;
  const busCode = (id: number) => f.buses.find((b) => b.id === id)?.code ?? "";
  const busOpts = mine.map((b) => <option key={b.id} value={b.id}>{b.code} {b.registration_no ?? ""}</option>);

  return (
    <div>
      <PageHeader title="GPS trackers" sub="Optional. Buses without a tracker use the crew phone (Crew console)." />
      <Section title="Trackers" flush>
        {devices.length === 0 ? <Empty>No trackers yet.</Empty> : (
          <ul className="divide-y divide-cx-line">
            {devices.map((d) => {
              const age = ageSec(d.last_seen_at);
              return (
                <li key={d.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-cx-text-2">
                    <span className="font-medium text-cx-text">{d.name}</span>
                    <span>Bus {busCode(d.bus_id)}</span>
                    <span>secret ends …{d.token_hint}</span>
                    <Status tone={!d.active ? "off" : age === null ? "warn" : age > 86400 ? "bad" : "ok"}>
                      {!d.active ? "Switched off" : age === null ? "Never heard from" : `Heard ${age < 60 ? "just now" : mins(age) + " ago"}`}</Status>
                    {d.last_ping_at && <span>last position {fmtTime(d.last_ping_at)} {d.last_lat != null && <a className={linkCls} href={osm(d.last_lat, d.last_lng)} target="_blank" rel="noreferrer">map</a>}</span>}
                    <span>{Number(d.total_pings).toLocaleString("en-IN")} positions used</span>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <ActionForm action={setTracker} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={d.id} />
                      <div><label className={labelCls}>Name</label><input name="name" defaultValue={d.name} className={inputBase + " w-40"} /></div>
                      <div><label className={labelCls}>Bus</label><select name="bus_id" defaultValue={d.bus_id} className={inputBase + " w-36"}>{busOpts}</select></div>
                      <label className="flex items-center gap-1.5 pb-1.5 text-[13px]"><input type="checkbox" name="active" defaultChecked={d.active} /> On</label>
                      <label className="flex items-center gap-1.5 pb-1.5 text-[13px]"><input type="checkbox" name="auto_trip" defaultChecked={d.auto_trip} /> Starts the trip itself</label>
                      <Submit className={btnGhost}>Save</Submit>
                    </ActionForm>
                    <Btn action={removeTracker} fields={{ id: d.id }} label="Remove" quiet confirm={`Remove the tracker ${d.name}?`} />
                  </div>
                  <SecretForm action={rotateTracker} button="New secret" className={btnGhost} url={url}><input type="hidden" name="id" value={d.id} /></SecretForm>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {mine.length > 0 && (
        <div className="mt-4">
          <Section title="Add a tracker">
            <SecretForm action={addTracker} button="Add tracker" className={btnPrimary} url={url}>
              <div><label className={labelCls} htmlFor="dn">Name</label><input id="dn" name="name" required maxLength={80} placeholder="Teltonika in B3" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="db">Bus</label><select required id="db" name="bus_id" className={inputCls}>{busOpts}</select></div>
              <label className="flex items-center gap-1.5 pb-1.5 text-[13px]"><input type="checkbox" name="auto_trip" /> Starts the trip itself</label>
            </SecretForm>
          </Section>
        </div>
      )}

      <div className="mt-4">
        <Section title="How trackers send positions">
          <div className="space-y-2 text-[13px] text-cx-text-2">
            <p>Address: <span className="font-mono">{url}</span>. Each tracker has its own secret; the campus and bus come from the tracker record, never from the request.</p>
            <p>JSON: <span className="font-mono">POST</span> with <span className="font-mono">Authorization: Bearer &lt;secret&gt;</span> and a body like
              <span className="font-mono"> {"{"}&quot;lat&quot;:19.07,&quot;lng&quot;:72.87,&quot;t&quot;:&quot;2026-12-01T07:10:00Z&quot;,&quot;speed&quot;:24{"}"}</span> (km/h), or a list of these.</p>
            <p>OsmAnd / Traccar Client protocol: <span className="font-mono">{url}?id=&lt;secret&gt;&amp;lat=..&amp;lon=..&amp;timestamp=..&amp;speed=..</span> (speed in knots).</p>
            <p>Positions count only while the bus&apos;s trip is running (started from the crew console, or by the tracker itself when &quot;Starts the trip itself&quot; is on: morning before noon, afternoon after). Up to 30 sends a minute per tracker; positions older than 15 minutes are ignored.</p>
          </div>
        </Section>
      </div>
    </div>
  );
}
