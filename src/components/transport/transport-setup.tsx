"use client";
// Buses and routes: which bus runs which route this year and with whom, the routes with their stops, and the buses.
import { useState } from "react";
import { Btn, IconBtn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, SidePanel } from "@/ui/kit";
import { None, PanelButton, Records, useClosePanel, usePanelOpen } from "@/components/student/record-list";
import { money, Notice, State, useAct } from "@/components/student/records";
import { PanelForm, Problem, SaveBar, SettingsHead, useDraft, Views } from "@/components/settings/kit";
import { saveBus, saveRoute, saveRun, saveStops, type StopInput } from "@/app/dashboard/settings/transport/actions";

export type BusRow = { id: number; code: string; registrationNo: string | null; capacity: number | null; active: boolean };
export type RouteRow = { id: number; code: string; name: string; notes: string | null; active: boolean; annualFee: number; stops: StopInput[] };
export type RunRow = { id: number; busId: number; routeId: number; driverId: number | null; conductorId: number | null; active: boolean };
export type StaffOpt = { id: number; name: string; role: string };

type Act = ReturnType<typeof useAct>;

// Reads a location out of whatever a person pastes: a Google Maps address-bar
// link (…/@18.52,73.85,17z or ?q=18.52,73.85 or !3d18.52!4d73.85) or "18.52, 73.85".
export function parseLocation(raw: string): { lat: number; lng: number } | null {
  const s = raw.trim();
  const pats = [/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/];
  for (const p of pats) {
    const m = s.match(p);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

type All = { buses: BusRow[]; routes: RouteRow[]; runs: RunRow[]; staff: StaffOpt[] };
export function TransportSetup({ year, ...all }: All & { year: string }) {
  const act = useAct();
  const [at, setAt] = useState<number | null>(null); // the route whose stops are shown
  const route = all.routes.find((r) => r.id === at);
  return (
    <div>
      <SettingsHead title="Buses and routes" />
      {route ? <Stops key={route.id} route={route} act={act} onBack={() => { act.setProblem(null); setAt(null); }} /> : (
        <Views label="Buses and routes" items={[
          { id: "runs", label: `This year, ${year}`, body: <Runs {...all} act={act} /> },
          { id: "routes", label: "Routes and stops", body: <Routes routes={all.routes} act={act} onStops={setAt} /> },
          { id: "buses", label: "Buses", body: <Buses buses={all.buses} act={act} /> },
        ]} />
      )}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------------ buses
function Buses({ buses, act }: { buses: BusRow[]; act: Act }) {
  return (
    <Records label="Buses" none="No buses yet." onOpen={() => act.setProblem(null)} right={<PanelButton label="Add a bus" icon="plus"><BusForm act={act} /></PanelButton>}
      columns={[{ label: "Bus", width: "28%" }, { label: "Registration" }, { label: "Seats", align: "right" }, { label: "In use", align: "center" }]}
      rows={buses.map((b) => ({ id: b.id, name: `Bus ${b.code}`, cells: [`Bus ${b.code}`, b.registrationNo, b.capacity, b.active ? <State key="u" kind="ok" word="In use" /> : "Not in use"], body: <BusForm b={b} act={act} /> }))} />
  );
}
function BusForm({ b, act }: { b?: BusRow; act: Act }) {
  const close = useClosePanel();
  const [f, setF] = useState({ code: b?.code ?? "", reg: b?.registrationNo ?? "", cap: b?.capacity ? String(b.capacity) : "", active: b?.active ?? true });
  return (
    <PanelForm act={act} save={b ? "Save" : "Add"} ready={!!f.code.trim()} onSave={() => act.run(() => saveBus({ id: b?.id ?? null, code: f.code, registrationNo: f.reg, capacity: f.cap ? Number(f.cap) : null, active: f.active }), close, b ? "Bus saved" : "Bus added")}>
      <Field label="Bus number" htmlFor="bus-code"><Input id="bus-code" required value={f.code} maxLength={12} placeholder="B3" onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
      <Field label="Registration" htmlFor="bus-reg"><Input id="bus-reg" value={f.reg} maxLength={20} placeholder="MH12 AB 1234" onChange={(e) => setF({ ...f, reg: e.target.value })} /></Field>
      <Field label="Seats" htmlFor="bus-cap"><Input id="bus-cap" type="number" min={1} max={120} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
      {b && <Checkbox className="flex" label="In use" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />}
    </PanelForm>
  );
}

// ------------------------------------------------------------------ routes and stops
function Routes({ routes, act, onStops }: { routes: RouteRow[]; act: Act; onStops: (id: number) => void }) {
  return (
    <Records label="Routes" none="No routes yet. Add a route, then its stops." onOpen={() => act.setProblem(null)} right={<PanelButton label="Add a route" icon="plus"><RouteForm act={act} onStops={onStops} /></PanelButton>}
      columns={[{ label: "Route", width: "36%" }, { label: "Stops", align: "right" }, { label: "Fee for the year", align: "right" }, { label: "In use", align: "center" }]}
      rows={routes.map((r) => ({ id: r.id, name: `${r.code} ${r.name}`, cells: [`${r.code} ${r.name}`, r.stops.length || <State key="s" kind="act" word="None yet" />, r.annualFee ? money(r.annualFee) : "", r.active ? <State key="u" kind="ok" word="In use" /> : "Not in use"],
        body: <RouteForm r={r} act={act} onStops={onStops} /> }))} />
  );
}
function RouteForm({ r, act, onStops }: { r?: RouteRow; act: Act; onStops: (id: number) => void }) {
  const close = useClosePanel();
  const [f, setF] = useState({ code: r?.code ?? "", name: r?.name ?? "", fee: r?.annualFee ? String(r.annualFee) : "", active: r?.active ?? true });
  const save = () => {
    let made: number | undefined;
    act.run(async () => { const res = await saveRoute({ id: r?.id ?? null, code: f.code, name: f.name, notes: r?.notes ?? "", active: f.active, annualFee: Number(f.fee || 0) }); if (res.ok) made = res.id; return res; },
      () => { close(); if (!r && made) onStops(made); }, r ? "Route saved" : "Route added. Now add its stops.");
  };
  return (
    <PanelForm act={act} save={r ? "Save" : "Add"} ready={!!f.code.trim() && !!f.name.trim()} onSave={save}
      more={r && <Btn onClick={() => onStops(r.id)}>{r.stops.length ? `Its ${r.stops.length} ${r.stops.length === 1 ? "stop" : "stops"}` : "Add its stops"}</Btn>}>
      <Field label="Code" htmlFor="rt-code"><Input id="rt-code" required value={f.code} maxLength={12} placeholder="R3" onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
      <Field label="Name" htmlFor="rt-name"><Input id="rt-name" required value={f.name} maxLength={80} placeholder="Baner and Aundh" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Fee for the year, in rupees" htmlFor="rt-fee" hint="Added to the fee instalments of every student on this route. 0 for none."><Input id="rt-fee" inputMode="decimal" value={f.fee} placeholder="0" onChange={(e) => setF({ ...f, fee: e.target.value })} /></Field>
      {r && <Checkbox className="flex" label="In use" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />}
    </PanelForm>
  );
}

type StopDraft = { id: number | null; name: string; landmark: string; lat: string; lng: string; am: string; pm: string };
const toDraft = (s: StopInput): StopDraft => ({ id: s.id, name: s.name, landmark: s.landmark, lat: s.lat == null ? "" : String(s.lat), lng: s.lng == null ? "" : String(s.lng), am: s.am, pm: s.pm });

function Stops({ route, act, onBack }: { route: RouteRow; act: Act; onBack: () => void }) {
  const draft = useDraft(route.stops.map(toDraft));
  const [open, setOpen] = usePanelOpen<number>(null);
  const stops = draft.value;
  const set = (i: number, patch: Partial<StopDraft>) => draft.set((a) => a.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => draft.set((a) => { const b = [...a], j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const add = () => draft.set((a) => [...a, { id: null, name: "", landmark: "", lat: "", lng: "", am: "", pm: "" }]);
  const save = () => act.run(() => saveStops(route.id, stops.map((s) => ({ id: s.id, name: s.name, landmark: s.landmark, lat: s.lat === "" ? null : Number(s.lat), lng: s.lng === "" ? null : Number(s.lng), am: s.am, pm: s.pm }))), draft.keep, "Stops saved");
  const now = open === null ? undefined : stops[open];
  return (
    <section aria-label={`Stops of ${route.code} ${route.name}`}>
      <Btn kind="quiet" icon="caret-left" disabled={act.pending || draft.changed} title={draft.changed ? "Save or undo your changes first" : undefined} onClick={onBack}>All routes</Btn>
      <div className="mb-4 mt-3 flex flex-wrap items-center gap-3"><h2 className="t-h2 mr-auto text-ink-900">Stops of {route.code} {route.name}, in the order the bus reaches them</h2><Btn icon="plus" onClick={add}>Add a stop</Btn></div>
      {stops.length === 0 ? <None>No stops yet. Start with the first pick-up point.</None> : (
        <div className="overflow-x-auto">
          <table className="kc-table w-full min-w-[900px] text-left">
            <thead><tr><th scope="col" style={{ width: 56 }}>Stop</th><th scope="col">Name <span className="text-cx-bad">*</span></th><th scope="col">Landmark</th><th scope="col">Morning</th><th scope="col">Afternoon</th><th scope="col">On the map</th><th scope="col"><span className="sr-only">Move or remove</span></th></tr></thead>
            <tbody>{stops.map((s, i) => (
              <tr key={s.id ?? `new-${i}`}>
                <th scope="row" className="tabular">{i + 1}</th>
                <td><Input required className="h-9" aria-label={`Name of stop ${i + 1}`} value={s.name} maxLength={80} placeholder="Baner Gaon" onChange={(e) => set(i, { name: e.target.value })} /></td>
                <td><Input className="h-9" aria-label={`Landmark of stop ${i + 1}`} value={s.landmark} maxLength={120} onChange={(e) => set(i, { landmark: e.target.value })} /></td>
                <td><Input className="h-9 w-32!" type="time" aria-label={`Morning time at stop ${i + 1}`} value={s.am} onChange={(e) => set(i, { am: e.target.value })} /></td>
                <td><Input className="h-9 w-32!" type="time" aria-label={`Afternoon time at stop ${i + 1}`} value={s.pm} onChange={(e) => set(i, { pm: e.target.value })} /></td>
                <td><Btn size={28} kind={s.lat !== "" && s.lng !== "" ? "quiet" : "secondary"} onClick={() => { act.setProblem(null); setOpen(i); }}>{s.lat !== "" && s.lng !== "" ? "Change" : "Set the place"}</Btn></td>
                <td><span className="flex justify-end"><IconBtn icon="caret-up" label={`Move stop ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} /><IconBtn icon="caret-down" label={`Move stop ${i + 1} down`} disabled={i === stops.length - 1} onClick={() => move(i, 1)} /><IconBtn icon="trash" label={`Remove stop ${i + 1}`} onClick={() => draft.set((a) => a.filter((_, j) => j !== i))} /></span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <SaveBar changed={draft.changed} act={act} save="Save stops" onUndo={draft.undo} onSave={save} />
      <SidePanel open={!!now} onClose={() => { act.setProblem(null); setOpen(null); }} title={`Where stop ${(open ?? 0) + 1} is`}>{now && open !== null && <Place key={open} s={now} act={act} onSet={(lat, lng) => set(open, { lat, lng })} />}</SidePanel>
    </section>
  );
}
function Place({ s, act, onSet }: { s: StopDraft; act: Act; onSet: (lat: string, lng: string) => void }) {
  const [paste, setPaste] = useState("");
  function here() {
    act.setProblem(null);
    if (!navigator.geolocation) { act.setProblem("This device cannot share its location. Paste a Google Maps link instead."); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => onSet(pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6)),
      () => act.setProblem("Location was not shared. Allow location for this site, or paste a Google Maps link."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  return (
    <div className="space-y-5">
      {s.lat !== "" && s.lng !== "" ? <State kind="ok" word={`Set at ${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}`} full /> : <p>The place is needed before the stops can be saved.</p>}
      <Field label="Google Maps link" htmlFor="stop-link" hint="Find the stop in Google Maps and copy the link from the address bar."><Input id="stop-link" value={paste} onChange={(e) => { setPaste(e.target.value); const loc = parseLocation(e.target.value); if (loc) onSet(loc.lat.toFixed(6), loc.lng.toFixed(6)); }} /></Field>
      <Btn onClick={here}>I am standing there now</Btn>
      <Problem act={act} />
    </div>
  );
}

// ------------------------------------------------------------------ runs this year
function Runs({ runs, buses, routes, staff, act }: All & { act: Act }) {
  const busName = (id: number) => `Bus ${buses.find((b) => b.id === id)?.code ?? ""}`;
  const routeName = (id: number) => { const r = routes.find((x) => x.id === id); return r ? `${r.code} ${r.name}` : ""; };
  const person = (id: number | null) => (id ? staff.find((s) => s.id === id)?.name ?? "" : <State kind="act" word="Not set" />);
  const form = (r?: RunRow) => <RunForm r={r} buses={buses} routes={routes} staff={staff} act={act} />;
  return (
    <>
      <Records label="Which bus runs which route" none="No bus runs yet this year." onOpen={() => act.setProblem(null)} right={<PanelButton label="Add a run" icon="plus" title="Which bus runs which route">{form()}</PanelButton>}
        columns={[{ label: "Bus", width: "16%" }, { label: "Route" }, { label: "Driver" }, { label: "Conductor" }, { label: "Running", align: "center" }]}
        rows={runs.map((r) => ({ id: r.id, name: `${busName(r.busId)} on ${routeName(r.routeId)}`, cells: [busName(r.busId), routeName(r.routeId), person(r.driverId), person(r.conductorId), r.active ? <State key="a" kind="ok" word="Running" /> : "Stopped"], body: form(r) }))} />
      <p className="mt-4">The conductor runs the trip on their phone, under Transport, and families then see where the bus is.</p>
    </>
  );
}
function RunForm({ r, buses, routes, staff, act }: Omit<All, "runs"> & { r?: RunRow; act: Act }) {
  const close = useClosePanel();
  const [f, setF] = useState({ bus: r ? String(r.busId) : "", route: r ? String(r.routeId) : "", driver: r?.driverId ? String(r.driverId) : "", conductor: r?.conductorId ? String(r.conductorId) : "", active: r?.active ?? true });
  const crewFirst = [...staff].sort((a, b) => Number(b.role === "transport") - Number(a.role === "transport") || a.name.localeCompare(b.name));
  const crew = (label: string, key: "driver" | "conductor") => (
    <Field label={label} htmlFor={`run-${key}`}><Select id={`run-${key}`} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}><option value="">Not set</option>{crewFirst.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role === "transport" ? " (transport)" : ""}</option>)}</Select></Field>
  );
  return (
    <PanelForm act={act} save={r ? "Save" : "Add"} ready={!!f.bus && !!f.route} onSave={() => act.run(() => saveRun({ id: r?.id ?? null, busId: Number(f.bus), routeId: Number(f.route), driverId: Number(f.driver) || null, conductorId: Number(f.conductor) || null, active: f.active }), close, "Saved")}>
      <Field label="Bus" htmlFor="run-bus"><Select id="run-bus" required value={f.bus} onChange={(e) => setF({ ...f, bus: e.target.value })}><option value="">Choose</option>{buses.filter((b) => b.active || String(b.id) === f.bus).map((b) => <option key={b.id} value={b.id}>Bus {b.code}</option>)}</Select></Field>
      <Field label="Route" htmlFor="run-route"><Select id="run-route" required value={f.route} onChange={(e) => setF({ ...f, route: e.target.value })}><option value="">Choose</option>{routes.filter((x) => x.active || String(x.id) === f.route).map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</Select></Field>
      {crew("Driver", "driver")}
      {crew("Conductor", "conductor")}
      {r && <Checkbox className="flex" label="Running this year" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />}
    </PanelForm>
  );
}
