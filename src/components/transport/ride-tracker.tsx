"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/ui/parts";
import { FactsTable, Icon, Sign } from "@/ui/kit";
import { Records } from "@/components/student/records";
import type { Live, RiderView } from "@/lib/data/transport";
import { LOST_S, POLL_MS , serverSkewMs } from "@/components/transport/thresholds";

const LiveMap = dynamic(() => import("@/components/transport/live-map").then((m) => m.LiveMap), {
  ssr: false,
  loading: () => <div className="h-full min-h-[280px] w-full animate-pulse rounded-lg bg-panel" />,
});

// What a parent sees. Two rules govern everything here:
//   1. Never show a stale position as if it were live.
//   2. Never show a precise-looking ETA. It is an estimate and says so.
// Where the bus is stands first, with the map beside it on a computer and under
// it on a phone; then every stop of the route in one table.

const STALE_S = 60;      // no fix for a minute: say when it was last seen

export function RideTracker({
  ride,
  labels,
  serverNow,
}: {
  ride: RiderView;
  labels: Record<string, string>;
  /** The server's clock at render, so freshness does not depend on the phone's. */
  serverNow: string;
}) {
  // One client for the life of the component: the poll and the channel are both
  // torn down by bus id, so a new client per render would leak sockets.
  const supabase = useMemo(() => createClient(), []);
  const [live, setLive] = useState<Live | null>(ride.live);
  const [arrived, setArrived] = useState<number[]>(ride.arrivedStopIds);
  const [now, setNow] = useState(() => Date.now());
  // Sampled once from the server-rendered timestamp; see serverSkewMs.
  const [skew] = useState(() => serverSkewMs(serverNow));

  // One-second tick so the freshness read-out counts up on its own.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await supabase.schema("ops").from("bus_live").select("*").eq("bus_id", ride.busId).maybeSingle();
    if (!data) return;
    setLive(data as Live);
    if (data.trip_id) {
      const { data: ev } = await supabase.schema("ops").from("trip_stop_event")
        .select("route_stop_id").eq("trip_id", data.trip_id).eq("event", "arrived");
      setArrived((ev ?? []).map((e) => e.route_stop_id));
    }
  }, [supabase, ride.busId]);

  // Realtime, with polling as the fallback: a dropped socket must degrade to a
  // slower map, never to a frozen one. A backgrounded tab polls nothing — the
  // parent is not looking, and a school run lasts an hour.
  useEffect(() => {
    const channel = supabase
      .channel(`bus-live-${ride.busId}`)
      .on("postgres_changes",
        { event: "*", schema: "ops", table: "bus_live", filter: `bus_id=eq.${ride.busId}` },
        (payload) => setLive(payload.new as Live))
      .subscribe();

    let poll: ReturnType<typeof setInterval> | null = null;
    const start = () => { poll ??= setInterval(() => void refresh(), POLL_MS); };
    const stop = () => { if (poll) { clearInterval(poll); poll = null; } };

    // Coming back to the tab fetches at once: whatever the socket missed while
    // it was hidden would otherwise sit on screen for a further five seconds.
    const onVisibility = () => {
      if (document.hidden) stop();
      else { void refresh(); setNow(Date.now()); start(); }
    };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      supabase.removeChannel(channel);
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [supabase, ride.busId, refresh]);

  const myStop = ride.stops.find((s) => s.id === ride.pickupStopId) ?? null;
  // now is the DEVICE clock; updated_at is the SERVER's. Align them.
  const ageS = live?.updated_at
    ? Math.max(0, Math.round((now + skew - new Date(live.updated_at).getTime()) / 1000))
    : null;
  const lost = !live?.is_running || (ageS != null && ageS > LOST_S);
  const stale = !lost && ageS != null && ageS > STALE_S;

  const status = useMemo(() => {
    if (!live?.is_running) return { tone: "flat", text: labels.notRunning };
    if (lost) return { tone: "down", text: labels.signalLost };
    if (arrived.includes(ride.pickupStopId)) return { tone: "up", text: labels.passedYourStop };
    if (live.next_stop_id === ride.pickupStopId && live.eta_seconds != null) {
      const mins = Math.max(1, Math.round(live.eta_seconds / 60));
      return { tone: "up", text: `${labels.arrivingIn} ~${mins} ${labels.min}` };
    }
    // The afternoon run drives the route in reverse, so "how many stops away"
    // must be counted in the direction the bus is actually travelling.
    const order = ride.shift === "afternoon" ? [...ride.stops].reverse() : ride.stops;
    const myStop = ride.shift === "afternoon" ? ride.dropStopId : ride.pickupStopId;
    const stopsAway =
      order.findIndex((s) => s.id === myStop) -
      order.findIndex((s) => s.id === live.next_stop_id);
    if (stopsAway > 0) return { tone: "flat", text: `${stopsAway} ${stopsAway === 1 ? labels.stopAway : labels.stopsAway}` };
    return { tone: "flat", text: labels.onRoute };
  }, [live, lost, arrived, ride, labels]);

  // Freshness in words. Under a minute it is live; past that the age itself is
  // the news, so the seconds give way to whole minutes.
  const freshness = ageS == null ? labels.notStarted
    : lost || stale ? `${labels.lastSeen} ${Math.max(1, Math.round(ageS / 60))} ${labels.minAgo}`
    : `${labels.updated} ${labels.secondsAgo.replace("{n}", String(ageS))}`;

  const nextStopName = ride.stops.find((s) => s.id === live?.next_stop_id)?.name ?? null;
  const moving = !!live?.is_running && !lost;
  const bad = status.tone === "down"; // no signal from a running bus: the one state that is a problem

  return (
    <>
      <div className="mb-9 grid items-stretch gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card title={ride.busCode}>
          <p className={`text-[26px] font-[640] leading-8 tracking-[-0.02em] tabular ${bad ? "text-down" : ""}`}>{status.text}</p>
          <p className="mt-1 flex items-center gap-2 tabular">{stale && <Icon name="warning-circle" size={18} />}{freshness}</p>
          <div className="mt-5">
            <FactsTable facts={[
              [labels.yourStop, myStop?.name], [labels.morning, myStop?.sched_am?.slice(0, 5)], [labels.afternoon, myStop?.sched_pm?.slice(0, 5)],
              [labels.nextStop, moving && nextStopName], ["Stops left", moving && live?.stops_remaining != null && live.stops_remaining],
              [labels.route, `${ride.routeCode} ${ride.routeName}`], [labels.conductor, ride.conductor], [labels.driver, ride.driver],
            ]} />
          </div>
          {moving && <p className="mt-4">{labels.estimateNote}</p>}
        </Card>
        <div className="isolate h-[320px] overflow-hidden rounded-lg sm:h-[400px] lg:h-auto lg:min-h-[440px]">
          <LiveMap
            stops={ride.stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng }))}
            arrivedStopIds={arrived}
            nextStopId={live?.next_stop_id ?? null}
            buses={live && live.lat != null ? [{
              busId: ride.busId, code: ride.busCode, lat: live.lat, lng: live.lng,
              heading: live.heading, isRunning: live.is_running, staleSeconds: ageS,
            }] : []}
          />
        </div>
      </div>

      <Records title={labels.routeStops} named rows={ride.stops} rowKey={(s) => String(s.id)} name={(s) => s.name} none="No stops yet" page={40}
        cols={[
          { head: "Stop", cell: (s) => (s.id === ride.pickupStopId ? <b>{s.name}</b> : s.name), lead: true },
          { head: labels.morning, cell: (s) => s.sched_am?.slice(0, 5), align: "c", width: "14%" },
          { head: labels.afternoon, cell: (s) => s.sched_pm?.slice(0, 5), align: "c", width: "14%" },
          { head: "Bus today", cell: (s) => (arrived.includes(s.id) ? <Sign kind="ok" label="Reached" /> : live?.next_stop_id === s.id ? labels.nextStop : ""), align: "c", width: "16%" },
        ]} />
    </>
  );
}
