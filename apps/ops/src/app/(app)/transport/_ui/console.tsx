"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dot } from "@/components/ui";
import { endTrip, markArrived, pullArrived, sendPings, startTrip } from "../actions";

// The crew console (driver or conductor phone; the desk may open it on a monitor). Same behaviour as CampusTwin's
// conductor screen: positions are queued in memory and sent in batches every 10 s, so a dead zone costs time, not
// data; the database refuses positions for a trip that is no longer running today (0024 can_log_trip / 0317 relief crew).

type Shift = "morning" | "afternoon";
type Stop = { id: number; seq: number; name: string; landmark: string | null; sched_am: string | null; sched_pm: string | null; am: number; pm: number };
export type ConsoleData = {
  assignment_id: number; substitute: boolean;
  bus: { id: number; code: string; registration: string | null };
  route: { id: number; code: string; name: string };
  stops: Stop[];
  trip: { id: number; shift: Shift; started_at: string } | null;
  arrived: number[];
  done_today: Shift[];
};
type Ping = { lat: number; lng: number; speed_kmh: number | null; heading: number | null; accuracy_m: number | null; battery_pct: number | null; device_at: string };

const QUEUE_CAP = 2000;
const FLUSH_MS = 10_000;
const SILENT_S = 60;
const big = "inline-flex h-12 items-center justify-center rounded-md px-5 text-[15px] font-medium transition-colors disabled:opacity-50";

export function CrewConsole({ data }: { data: ConsoleData }) {
  const [tripId, setTripId] = useState<number | null>(data.trip?.id ?? null);
  const [shift, setShift] = useState<Shift>(data.trip?.shift ?? (new Date().getHours() < 12 ? "morning" : "afternoon"));
  const [arrived, setArrived] = useState<number[]>(data.arrived);
  const [closed, setClosed] = useState(false);
  const [queued, setQueued] = useState(0);
  const [lastSent, setLastSent] = useState<number | null>(null);
  const [fix, setFix] = useState<{ acc: number | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [startedAt, setStartedAt] = useState<number | null>(data.trip ? new Date(data.trip.started_at).getTime() : null);
  const queue = useRef<Ping[]>([]);
  const flushing = useRef(false);
  const watch = useRef<number | null>(null);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);

  const running = tripId !== null && !closed;
  const stops = shift === "morning" ? data.stops : [...data.stops].reverse();
  const next = stops.find((s) => !arrived.includes(s.id)) ?? null;
  const done = stops.filter((s) => arrived.includes(s.id)).length;

  const flush = useCallback(async (drain = false): Promise<boolean> => {
    if (!tripId || flushing.current) return queue.current.length === 0;
    flushing.current = true;
    try {
      while (queue.current.length) {
        const batch = queue.current.slice(0, 200);
        const r = await sendPings(tripId, batch).catch(() => ({ error: "offline" } as { error: string; closed?: boolean }));
        if ("closed" in r && r.closed) { setClosed(true); setErr("This trip has been closed."); return false; }
        if ("error" in r && r.error) { setErr("Not reaching the school. Positions are kept and sent when the signal returns."); return false; }
        queue.current = queue.current.slice(batch.length);
        setQueued(queue.current.length); setLastSent(Date.now()); setErr(null);
        if (!drain) break;
      }
      return queue.current.length === 0;
    } finally { flushing.current = false; }
  }, [tripId]);

  useEffect(() => { if (!running) return; const id = setInterval(() => void flush(), FLUSH_MS); return () => clearInterval(id); }, [running, flush]);
  useEffect(() => { if (!running) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [running]);

  // stops are mostly marked by the geofence in the database; keep the list in step
  useEffect(() => {
    if (!tripId) return;
    let alive = true;
    const pull = async () => {
      if (document.hidden) return;
      const r = await pullArrived(tripId).catch(() => null);
      if (!alive || !r) return;
      if (r.arrived) setArrived(r.arrived);
      if (r.running === false) setClosed(true);
    };
    void pull();
    const id = setInterval(() => void pull(), 15_000);
    return () => { alive = false; clearInterval(id); };
  }, [tripId]);

  useEffect(() => {
    if (!running) return;
    if (!("geolocation" in navigator)) { queueMicrotask(() => setErr("This phone has no location.")); return; }
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        const c = p.coords;
        setFix({ acc: c.accuracy ?? null });
        if (queue.current.length >= QUEUE_CAP) queue.current.shift();
        queue.current.push({
          lat: c.latitude, lng: c.longitude, speed_kmh: c.speed != null ? Math.round(c.speed * 3.6 * 10) / 10 : null,
          heading: c.heading ?? null, accuracy_m: c.accuracy ?? null, battery_pct: null, device_at: new Date(p.timestamp).toISOString(),
        });
        setQueued(queue.current.length);
      },
      (e) => setErr(e.code === 1 ? "Location is blocked. Allow location for this site in the browser settings." : "Waiting for a location fix."),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((w) => { wake.current = w; }).catch(() => {});
    return () => {
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
      void wake.current?.release().catch(() => {}); wake.current = null;
    };
  }, [running]);

  async function start() {
    setBusy(true); setErr(null);
    const r = await startTrip(data.assignment_id, shift).catch(() => ({ error: "Not reaching the school. Try again." } as { id?: number; error?: string }));
    setBusy(false);
    if (r.error || !r.id) { setErr(r.error ?? "The trip could not be started."); return; }
    setTripId(r.id); setClosed(false); setArrived([]); setStartedAt(Date.now());
  }
  async function end() {
    if (!tripId) return;
    setBusy(true);
    await flush(true);
    const r = await endTrip(tripId).catch(() => ({ error: "Not reaching the school. Try again." }));
    setBusy(false); setConfirmEnd(false);
    if (r.error) { setErr(r.error); return; }
    setTripId(null); setClosed(false); setStartedAt(null); queue.current = []; setQueued(0);
  }
  async function arrive(stop: number) {
    if (!tripId) return;
    const r = await markArrived(tripId, stop).catch(() => ({ error: "Not reaching the school." } as { error?: string; arrived?: number[] }));
    if (r.error) setErr(r.error); else if (r.arrived) setArrived(r.arrived);
  }

  const since = lastSent ? Math.round((now - lastSent) / 1000) : startedAt ? Math.round((now - startedAt) / 1000) : null;
  const silent = running && since !== null && since > SILENT_S;
  const finished = data.done_today.includes(shift) && !running;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <div className="rounded-[10px] border border-cx-line bg-cx-card p-4">
          <p className="text-[16px] font-semibold text-cx-text">{data.route.code} {data.route.name}</p>
          <p className="text-[13px] text-cx-muted">Bus {data.bus.code}{data.bus.registration ? ` · ${data.bus.registration}` : ""}{data.substitute ? " · relief crew today" : ""}</p>
          {!running && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(["morning", "afternoon"] as Shift[]).map((s) => (
                <button key={s} type="button" onClick={() => setShift(s)} aria-pressed={shift === s}
                  className={`h-10 rounded-md border text-[14px] ${shift === s ? "border-cx-text bg-cx-raised font-medium text-cx-text" : "border-cx-line text-cx-text-2"}`}>
                  {s === "morning" ? "Morning" : "Afternoon"}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3">
            {!running ? (
              <button type="button" disabled={busy || finished} onClick={start} className={`${big} w-full bg-cx-text text-white hover:bg-black`}>
                {finished ? "This run is finished for today" : "Start trip"}
              </button>
            ) : confirmEnd ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setConfirmEnd(false)} className={`${big} border border-cx-line-strong text-cx-text`}>Cancel</button>
                <button type="button" disabled={busy} onClick={end} className={`${big} bg-cx-bad text-white`}>End trip</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmEnd(true)} className={`${big} w-full border border-cx-line-strong text-cx-text`}>End trip</button>
            )}
          </div>
        </div>
        {running && (
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-4 text-[13.5px] text-cx-text-2">
            <p className="flex items-center gap-2"><Dot tone={silent ? "bad" : fix ? "ok" : "warn"} />
              {silent ? "Not sending" : fix ? `Location ok${fix.acc ? ` (±${Math.round(fix.acc)} m)` : ""}` : "Waiting for location"}</p>
            <p className="mt-1">{since !== null ? `Last sent ${since}s ago` : "Nothing sent yet"}{queued ? ` · ${queued} waiting` : ""}</p>
            <p className="mt-1">{done} of {stops.length} stops reached{next ? ` · next: ${next.name}` : ""}</p>
            <p className="mt-1 text-[12.5px] text-cx-muted">Keep this screen open during the trip.</p>
          </div>
        )}
        {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}
      </div>

      <div className="rounded-[10px] border border-cx-line bg-cx-card">
        <p className="border-b border-cx-line px-4 py-2.5 text-[14px] font-medium text-cx-text">Stops</p>
        <ul className="divide-y divide-cx-line">
          {stops.map((s) => {
            const isDone = arrived.includes(s.id); const isNext = next?.id === s.id;
            const n = shift === "morning" ? s.am : s.pm;
            const time = (shift === "morning" ? s.sched_am : s.sched_pm)?.slice(0, 5);
            return (
              <li key={s.id} className={`flex items-center gap-3 px-4 py-2.5 ${isNext ? "bg-cx-raised" : ""}`}>
                <Dot tone={isDone ? "ok" : isNext ? "warn" : "off"} />
                <div className="min-w-0 flex-1">
                  <p className={`text-[14px] ${isDone ? "text-cx-muted" : "text-cx-text"}`}>{s.name}</p>
                  <p className="text-[12.5px] text-cx-muted">{time}{n ? ` · ${n} rider${n === 1 ? "" : "s"}` : ""}{s.landmark ? ` · ${s.landmark}` : ""}</p>
                </div>
                {running && isNext && <button type="button" onClick={() => arrive(s.id)} className="h-10 rounded-md border border-cx-line-strong px-3 text-[13.5px] font-medium text-cx-text">Arrived</button>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
