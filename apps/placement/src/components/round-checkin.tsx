"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { btnGhost, btnPrimary, inputBase } from "@/components/ui";
import type { CheckinResult } from "@/app/(app)/office/drives/actions";

// Venue check-in on a phone or laptop: scan the student's QR code with the camera (browsers with BarcodeDetector), type the code
// under it, or tick the student in the list. Copied from the Alumni event check-in and adapted.
type Detector = { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type Person = { id: number; name: string; roll: string; checked: boolean };

export function RoundCheckin({ roundId, people, checkIn }: {
  roundId: number; people: Person[]; checkIn: (round: number, code: string | null, app: number | null) => Promise<CheckinResult>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [res, setRes] = useState<CheckinResult | null>(null);
  const [code, setCode] = useState("");
  const [done, setDone] = useState<Set<number>>(() => new Set(people.filter((p) => p.checked).map((p) => p.id)));
  const [q, setQ] = useState("");
  useEffect(() => { if ("BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia) setCanScan(true); }, []); // eslint-disable-line react-hooks/set-state-in-effect

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setScanning(false); }, []);
  useEffect(() => stop, [stop]);

  async function submit(raw: string | null, app: number | null) {
    if (busy.current) return;
    busy.current = true;
    const m = raw ? /[a-z0-9]{12}/i.exec(raw.trim()) : null;
    const r = await checkIn(roundId, m ? m[0].toLowerCase() : raw, app);
    setRes(r);
    if (r.ok && app) setDone((s) => new Set(s).add(app));
    window.setTimeout(() => { busy.current = false; }, raw ? 2000 : 300);
  }

  async function start() {
    setRes(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      stream.current = s;
      setScanning(true);
      const v = video.current!;
      v.srcObject = s;
      await v.play();
      const Det = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      const det = new Det({ formats: ["qr_code"] });
      const tick = async () => {
        if (!stream.current) return;
        try { const codes = await det.detect(v); if (codes[0]?.rawValue) await submit(codes[0].rawValue, null); } catch { /* keep scanning */ }
        window.setTimeout(tick, 400);
      };
      tick();
    } catch {
      setRes({ ok: false, message: "The camera could not be opened. Type the code instead." });
      stop();
    }
  }

  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.roll.toLowerCase().startsWith(q.toLowerCase())).slice(0, 100);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {canScan && (scanning ? <button type="button" onClick={stop} className={btnGhost}>Stop camera</button> : <button type="button" onClick={start} className={btnPrimary}>Scan QR codes</button>)}
        <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) { submit(code, null); setCode(""); } }} className="flex gap-2">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code under the QR" className={inputBase + " w-44 font-mono"} aria-label="Check-in code" />
          <button className={btnGhost}>Check in</button>
        </form>
      </div>
      <video ref={video} playsInline muted className={scanning ? "w-full max-w-sm rounded-md border border-cx-line" : "hidden"} />
      {res && <p role="status" className={`rounded-md border px-4 py-2.5 text-[14px] ${res.ok ? "border-cx-line bg-cx-card text-cx-text" : "border-cx-bad/40 bg-cx-card text-cx-bad"}`}>{res.message}{res.roll ? ` (${res.roll})` : ""}</p>}
      <div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name or roll number" className={inputBase + " w-64"} aria-label="Find" />
        <ul className="mt-2 divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
          {shown.map((p) => (
            <li key={p.id} className="flex items-center justify-between px-3 py-2">
              <span>{p.roll} {p.name}</span>
              {done.has(p.id) ? <span className="text-cx-muted">Checked in</span> : <button type="button" onClick={() => submit(null, p.id)} className={btnGhost}>Check in</button>}
            </li>
          ))}
          {!shown.length && <li className="px-3 py-2 text-cx-muted">Nobody matches.</li>}
        </ul>
      </div>
    </div>
  );
}
