"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Camera scanning with the browser's own reader (BarcodeDetector: Chrome and Edge on Android, ChromeOS and macOS, Samsung
// Internet; Safari on iPhone from iOS 17 behind no flag in most builds; not in Firefox or Chrome on Windows/Linux desktops).
// Where it is missing the button is not shown and the typed / USB-scanner box next to it keeps working. The code read is
// handed to the same handler the typed box uses, so the database checks are identical.
type Detected = { rawValue: string };
type Detector = { detect(src: HTMLVideoElement): Promise<Detected[]> };
type DetectorCtor = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

const WANT = ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "itf", "codabar"];

export function CameraScan({ onCode, label = "Scan with camera", barcodes = false, className }: {
  onCode: (code: string) => void; label?: string; barcodes?: boolean; className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const handler = useRef(onCode);
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { handler.current = onCode; }, [onCode]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount (no window on the server)
    setSupported(typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setOn(false);
  }, []);
  useEffect(() => stop, [stop]);

  async function start() {
    setErr(null);
    try {
      const Det = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
      const have = (await Det.getSupportedFormats?.().catch(() => null)) ?? ["qr_code"];
      const formats = (barcodes ? WANT : ["qr_code"]).filter((f) => have.includes(f));
      const det = new Det({ formats: formats.length ? formats : ["qr_code"] });
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.current = s;
      setOn(true);
      const v = video.current!;
      v.srcObject = s;
      await v.play();
      const tick = async () => {
        if (!stream.current) return;
        try {
          const found = await det.detect(v);
          const code = found[0]?.rawValue?.trim();
          const now = Date.now();
          if (code && !(code === last.current.code && now - last.current.at < 3500)) {
            last.current = { code, at: now };
            if ("vibrate" in navigator) navigator.vibrate(50);
            handler.current(code);
          }
        } catch { /* frame not ready */ }
        timer.current = setTimeout(tick, 350);
      };
      tick();
    } catch {
      setErr("The camera could not be opened. Allow camera access, or type the code.");
      stop();
    }
  }

  if (!supported) return null;
  return (
    <div className={className}>
      {on
        ? <button type="button" onClick={stop} className="h-9 rounded-[10px] border border-cx-line-strong bg-white px-3 text-[13.5px] text-cx-text">Stop camera</button>
        : <button type="button" onClick={start} className="h-9 rounded-[10px] border border-cx-line-strong bg-white px-3 text-[13.5px] text-cx-text">{label}</button>}
      <video ref={video} playsInline muted className={on ? "mt-2 aspect-[4/3] w-full max-w-sm rounded-md bg-black object-cover" : "hidden"} />
      {err && <p role="alert" className="mt-1.5 text-[12.5px] text-cx-bad">{err}</p>}
    </div>
  );
}

// Inside a <form>: a code read by the camera fills the named field and submits the form (same path as typing + Enter).
export function CameraSubmit({ field, label, barcodes }: { field: string; label?: string; barcodes?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const onCode = useCallback((code: string) => {
    const form = box.current?.closest("form");
    const input = form?.elements.namedItem(field) as HTMLInputElement | null;
    if (!form || !input) return;
    input.value = code;
    form.requestSubmit();
  }, [field]);
  return <div ref={box} className="mt-2"><CameraScan onCode={onCode} label={label} barcodes={barcodes} /></div>;
}
