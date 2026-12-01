"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkIn, checkInSearch } from "@/app/(app)/events/actions";
import { btnGhost, btnPrimary, inputCls } from "@/components/ui";

// Check-in on a phone: scan the QR code with the camera (browsers that have BarcodeDetector), or search by name.
type Result = { ok: boolean; message: string; name?: string; batch?: number; seats?: number; ticket?: string; already?: boolean; undone?: boolean };
type Hit = { registration_id: number; name: string; batch_year: number | null; ticket: string | null; seats: number; checked_in_at: string | null };
type Detector = { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> };

export function EventCheckin({ eventId }: { eventId: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [canScan, setCanScan] = useState(false);
  useEffect(() => { const ok = "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia; if (ok) setCanScan(true); }, []); // eslint-disable-line react-hooks/set-state-in-effect

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setScanning(false); }, []);
  useEffect(() => stop, [stop]);

  async function scan(raw: string) {
    const m = /[0-9a-f]{32}/.exec(raw);
    if (!m || busy.current) return;
    busy.current = true;
    setRes(await checkIn(eventId, m[0], null));
    window.setTimeout(() => { busy.current = false; }, 2500);
  }
  async function start() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      stream.current = s; setScanning(true);
      await new Promise((r) => setTimeout(r, 50));
      if (video.current) { video.current.srcObject = s; await video.current.play(); }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const det: Detector = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
      const loop = async () => {
        if (!stream.current || !video.current) return;
        try { const f = await det.detect(video.current); if (f[0]) await scan(f[0].rawValue); } catch { /* keep trying */ }
        window.setTimeout(loop, 400);
      };
      loop();
    } catch { setRes({ ok: false, message: "The camera could not be opened. Search by name instead." }); stop(); }
  }
  async function find(e: React.FormEvent) { e.preventDefault(); setHits(await checkInSearch(eventId, q)); }
  async function mark(id: number, undo = false) {
    setRes(await checkIn(eventId, null, id, undo));
    setHits(await checkInSearch(eventId, q));
  }
  const tone = res ? (res.ok && !res.already ? "text-cx-ok" : res.ok ? "text-cx-warn" : "text-cx-bad") : "";
  return (
    <div className="space-y-4">
      {res && (
        <div role="status" className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-4">
          <p className={`text-[17px] font-semibold ${tone}`}>{res.message}</p>
          {res.name && <p className="mt-0.5 text-[14px] text-cx-text-2">{res.name}{res.batch ? ` (${res.batch})` : ""}{res.ticket ? ` · ${res.ticket}` : ""}{res.seats ? ` · ${res.seats} seat${res.seats > 1 ? "s" : ""}` : ""}</p>}
        </div>
      )}
      <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
        {canScan ? (
          <>
            {scanning && <video ref={video} playsInline muted className="mb-3 aspect-square w-full max-w-sm rounded-md bg-black object-cover" />}
            <button type="button" onClick={scanning ? stop : start} className={scanning ? btnGhost : btnPrimary}>{scanning ? "Stop camera" : "Scan a ticket"}</button>
          </>
        ) : <p className="text-[13.5px] text-cx-muted">This browser cannot scan codes. Use the search below, or open this page in a recent Chrome or Edge on the phone.</p>}
      </div>
      <form onSubmit={find} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" className={`${inputCls} max-w-sm`} />
        <button className={btnGhost} type="submit">Search</button>
      </form>
      {hits.length > 0 && (
        <ul className="divide-y divide-cx-line rounded-[10px] border border-cx-line bg-cx-card">
          {hits.map((h) => (
            <li key={h.registration_id} className="flex items-center justify-between gap-3 px-5 py-3">
              <span className="text-[14px] text-cx-text">{h.name}<span className="ml-2 text-[12.5px] text-cx-muted">{h.batch_year ?? ""} {h.ticket ?? ""} · {h.seats} seat{h.seats > 1 ? "s" : ""}</span></span>
              {h.checked_in_at ? <button type="button" className={btnGhost} onClick={() => mark(h.registration_id, true)}>Undo check-in</button> : <button type="button" className={btnPrimary} onClick={() => mark(h.registration_id)}>Check in</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
