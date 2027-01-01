"use client";
// Exam areas: the places where a student must be for an online test, each a middle point and how far around it. One table; adding one and
// changing one use the same form in the side panel.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input } from "@/components/ui/field";
import { ConfirmDialog, Icon } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { PanelForm, SettingsHead } from "./kit";
import { saveZone, removeZone } from "@/app/dashboard/settings/exam-areas/actions";

type Zone = { id: number; name: string; lat: number; lng: number; radius_m: number };
type Act = ReturnType<typeof useAct>;
const map = (z: { lat: number; lng: number }) => `https://www.openstreetmap.org/?mlat=${z.lat}&mlon=${z.lng}#map=16/${z.lat}/${z.lng}`;
const far = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
// "28.6139, 77.2090" (as copied from Google Maps or OpenStreetMap)
const parse = (v: string) => { const m = v.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/); return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; };
const MapLink = ({ at, children }: { at: { lat: number; lng: number }; children: string }) => <a href={map(at)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 underline underline-offset-2">{children}<Icon name="arrow-square-out" size={16} /></a>;

export function ExamAreas({ zones, canEdit }: { zones: Zone[]; canEdit: boolean }) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Exam areas" actions={canEdit && <PanelButton label="Add an area" icon="plus"><AreaForm act={act} /></PanelButton>} />
      <Records art="no-exams" label="Exam areas" none="No exam areas yet. Add a place where students should sit for an online test." onOpen={() => act.setProblem(null)}
        columns={[{ label: "Area", width: "40%" }, { label: "Middle of the area" }, { label: "Up to", align: "right" }]}
        rows={zones.map((z) => ({
          id: z.id, name: z.name, cells: [z.name, `${z.lat.toFixed(5)}, ${z.lng.toFixed(5)}`, far(z.radius_m)],
          body: canEdit ? <><AreaForm key={`${z.name}:${z.lat}:${z.lng}:${z.radius_m}`} act={act} zone={z} /><Remove act={act} zone={z} /></>
            : <Facts facts={[["Middle of the area", `${z.lat.toFixed(5)}, ${z.lng.toFixed(5)}`], ["Up to", far(z.radius_m)], ["Map", <MapLink key="m" at={z}>Show on the map</MapLink>]]} />,
        }))} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function AreaForm({ act, zone }: { act: Act; zone?: Zone }) {
  const close = useClosePanel();
  const [name, setName] = useState(zone?.name ?? "");
  const [where, setWhere] = useState(zone ? `${zone.lat}, ${zone.lng}` : "");
  const [radius, setRadius] = useState(String(zone?.radius_m ?? 300));
  const [locating, setLocating] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const at = parse(where);
  const here = () => {
    act.setProblem(null); setFound(null);
    if (!navigator.geolocation) { act.setProblem("This device can't share its location"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => { setLocating(false); setWhere(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`); setFound(`Your place, right to about ${Math.round(p.coords.accuracy)} m.`); },
      () => { setLocating(false); act.setProblem("We couldn't get your location. Allow it in your browser, or paste the two numbers from a map."); }, { enableHighAccuracy: true, timeout: 15000 });
  };
  return (
    <PanelForm act={act} save={zone ? "Save" : "Add the area"} ready={!!name.trim() && !!at} onSave={() => at && act.run(() => saveZone(zone?.id ?? null, name, at.lat, at.lng, Number(radius)), zone ? undefined : close)}>
      <Field label="Name" htmlFor="area-name"><Input id="area-name" required placeholder="Block C exam hall" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div>
        <Field label="Middle of the area" htmlFor="area-at" hint="Stand in the middle and use your location, or right-click the spot in Google Maps and copy the two numbers."><Input id="area-at" required placeholder="28.613900, 77.209000" value={where} onChange={(e) => { setWhere(e.target.value); setFound(null); }} /></Field>
        <div className="mt-3 flex flex-wrap items-center gap-4"><Btn size={28} disabled={locating} onClick={here}>{locating ? "Finding you" : "Use my location"}</Btn>{at && <MapLink at={at}>Show on the map</MapLink>}</div>
        {found && <p role="status" className="mt-2">{found}</p>}
      </div>
      <Field label="How far around, in metres" htmlFor="area-r" hint="Leave some room: indoors a phone can be wrong by 20 to 50 m."><Input id="area-r" required inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} /></Field>
    </PanelForm>
  );
}

function Remove({ act, zone }: { act: Act; zone: Zone }) {
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Btn className="mt-7" kind="danger" icon="trash" onClick={() => { act.setProblem(null); setAsking(true); }}>Remove this area</Btn>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Remove ${zone.name}?`} confirm="Remove" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => removeZone(zone.id), () => { setAsking(false); close(); })}>Tests that chose it then use the other areas.</ConfirmDialog>
    </>
  );
}
