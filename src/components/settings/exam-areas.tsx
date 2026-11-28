"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveZone, removeZone } from "@/app/dashboard/settings/exam-areas/actions";

type Zone = { id: number; name: string; lat: number; lng: number; radius_m: number };
type Msg = { ok: boolean; text: string } | null;
const map = (z: { lat: number; lng: number }) => `https://www.openstreetmap.org/?mlat=${z.lat}&mlon=${z.lng}#map=16/${z.lat}/${z.lng}`;
// "28.6139, 77.2090" (as copied from Google Maps or OpenStreetMap)
const parse = (v: string) => { const m = v.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/); return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; };

export function ExamAreas({ zones, canEdit }: { zones: Zone[]; canEdit: boolean }) {
  const [f, setF] = useState({ id: null as number | null, name: "", at: "", radius: "300" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [locating, setLocating] = useState(false);
  const router = useRouter();
  const here = () => {
    if (!navigator.geolocation) { setMsg({ ok: false, text: "This device cannot give its location." }); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => { setLocating(false); setF((x) => ({ ...x, at: `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}` }));
      setMsg({ ok: true, text: `Your location, accurate to about ${Math.round(p.coords.accuracy)} m.` }); },
      () => { setLocating(false); setMsg({ ok: false, text: "Location was not allowed. Allow it in the browser, or paste the centre from a map." }); }, { enableHighAccuracy: true, timeout: 15000 });
  };
  const at = parse(f.at);
  return (
    <div className="space-y-4 text-[13px]">
      <Card>
        <CardHeader title={`Areas (${zones.length})`} />
        <CardBody className="p-0">{zones.length === 0 ? <p className="px-4 py-3 text-ink-500">No exam areas yet.</p> : (
          <table className="w-full"><tbody>{zones.map((z) => (
            <tr key={z.id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-2 font-medium">{z.name}</td>
              <td className="px-2 py-2 tabular text-ink-700">{z.lat.toFixed(5)}, {z.lng.toFixed(5)} · {z.radius_m >= 1000 ? `${z.radius_m / 1000} km` : `${z.radius_m} m`} around</td>
              <td className="px-4 py-2 text-right"><a href={map(z)} target="_blank" rel="noopener noreferrer" className="text-[#0F6CBD] hover:underline">map</a>
                {canEdit && <> · <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setF({ id: z.id, name: z.name, at: `${z.lat}, ${z.lng}`, radius: String(z.radius_m) })}>change</button> · <button type="button" className="text-ink-500 hover:text-down"
                  onClick={() => start(async () => { const r = await removeZone(z.id); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); router.refresh(); })}>remove</button></>}</td>
            </tr>))}</tbody></table>)}
        </CardBody>
      </Card>
      {canEdit && <Card>
        <CardHeader title={f.id ? "Change the area" : "Add an area"} />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label>Name<Input className="mt-1" aria-label="Area name" placeholder="Main campus, or Block C exam hall" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label>Centre (latitude, longitude)<Input className="mt-1" aria-label="Area centre" placeholder="28.613900, 77.209000" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></label>
            <label>Radius in metres<Input className="mt-1" inputMode="numeric" aria-label="Area radius in metres" value={f.radius} onChange={(e) => setF({ ...f, radius: e.target.value })} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" disabled={locating} onClick={here}>{locating ? "Finding where you are…" : "Use my location here"}</Button>
            {at && <a href={map(at)} target="_blank" rel="noopener noreferrer" className="text-[#0F6CBD] hover:underline">check on the map</a>}
            <Button size="sm" disabled={pending || !f.name.trim() || !at} onClick={() => start(async () => {
              const r = await saveZone(f.id, f.name, at!.lat, at!.lng, Number(f.radius));
              setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
              if (r.ok) { setF({ id: null, name: "", at: "", radius: "300" }); router.refresh(); }
            })}>{f.id ? "Save the change" : "Add the area"}</Button>
            {f.id && <button type="button" className="text-ink-500 hover:underline" onClick={() => setF({ id: null, name: "", at: "", radius: "300" })}>cancel</button>}
          </div>
          {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
          <p className="text-[12px] text-ink-500">Stand in the middle of the area and press &quot;Use my location here&quot;, or right-click the spot in Google Maps and copy the two numbers. Make the radius cover the whole campus or block with some room to spare: phone locations indoors can be off by 20 to 50 m. A university&apos;s campuses each add their own areas.</p>
        </CardBody>
      </Card>}
    </div>
  );
}
