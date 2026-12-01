"use client";
import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import "leaflet/dist/leaflet.css";

export type MapBus = { id: number; code: string; lat: number; lng: number; running: boolean; ageSec: number | null; selected: boolean };
export type MapStop = { id: number; name: string; lat: number; lng: number; route: string; next: boolean };

function draw(Lf: typeof L | null, m: L.Map | null, g: L.LayerGroup | null, buses: MapBus[], stops: MapStop[], fitted: { current: boolean }) {
  if (!Lf || !m || !g) return;
  g.clearLayers();
  const pts: [number, number][] = [];
  for (const s of stops) {
    Lf.circleMarker([s.lat, s.lng], { radius: s.next ? 6 : 4, color: "#555", weight: 1, fillColor: s.next ? "#f59e0b" : "#fff", fillOpacity: 1 })
      .bindTooltip(`${s.route} · ${s.name}${s.next ? " (next)" : ""}`).addTo(g);
    pts.push([s.lat, s.lng]);
  }
  for (const b of buses) {
    const stale = (b.ageSec ?? 0) > 300;
    const color = !b.running ? "#9ca3af" : stale ? "#dc2626" : "#16a34a";
    Lf.marker([b.lat, b.lng], {
      icon: Lf.divIcon({ className: "", iconSize: [0, 0], html: `<span style="display:inline-block;transform:translate(-50%,-50%);padding:2px 6px;border-radius:6px;font:600 12px system-ui;color:#fff;background:${color};border:2px solid ${b.selected ? "#111" : "#fff"};white-space:nowrap">${b.code.replace(/[<>&"]/g, "")}</span>` }),
    }).bindTooltip(`${b.code}${b.running ? (stale ? " · no signal for a while" : " · running") : " · not on a trip"}`).addTo(g);
    pts.push([b.lat, b.lng]);
  }
  if (!fitted.current && pts.length) {
    m.fitBounds(Lf.latLngBounds(pts).pad(0.15), { maxZoom: 15 });
    fitted.current = true;
  }
}

// Live bus map (Leaflet + OpenStreetMap tiles). Leaflet touches window, so it is loaded in the browser only; the map is
// made once and its layers are redrawn from props when the page refreshes (every 20 seconds), so it does not flicker.
export function LiveMap({ buses, stops }: { buses: MapBus[]; stops: MapStop[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const lib = useRef<typeof L | null>(null);
  const fitted = useRef(false);
  const latest = useRef({ buses, stops });

  useEffect(() => {
    let gone = false;
    (async () => {
      const Lf = (await import("leaflet")).default;
      if (gone || !box.current || map.current) return;
      lib.current = Lf;
      map.current = Lf.map(box.current, { zoomControl: true, attributionControl: true }).setView([20.6, 78.9], 5);
      Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map.current);
      layer.current = Lf.layerGroup().addTo(map.current);
      draw(Lf, map.current, layer.current, latest.current.buses, latest.current.stops, fitted);
    })();
    return () => { gone = true; map.current?.remove(); map.current = null; layer.current = null; fitted.current = false; };
  }, []);

  useEffect(() => { latest.current = { buses, stops }; draw(lib.current, map.current, layer.current, buses, stops, fitted); });

  return <div ref={box} className="h-[380px] w-full overflow-hidden rounded-[10px] border border-cx-line" role="region" aria-label="Map of buses and stops" />;
}
