"use client";
import { useEffect, useRef, useState } from "react";
import { btnGhost, labelCls } from "@/components/ui";

// The guard's camera at sign-in (0868): a live preview from the desk's webcam or the tablet/phone's back camera, one tap to take the
// picture, shrunk to a small JPEG here (about 50 KB) and sent with the form in a hidden field. Where the browser can't open the
// camera, the phone's own camera opens through the file picker instead.
const MAX_SIDE = 640;

function shrink(src: CanvasImageSource, w: number, h: number): string {
  const s = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.72);
}

export function PhotoCapture({ name = "photo" }: { name?: string }) {
  const [shot, setShot] = useState("");
  const [live, setLive] = useState(false);
  const [err, setErr] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(false); };
  useEffect(() => stop, []);
  // the form is cleared after each sign-in: clear the photo with it
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const onReset = () => { setShot(""); setErr(""); stop(); };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  async function open() {
    setErr("");
    if (!navigator.mediaDevices?.getUserMedia) { file.current?.click(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      stream.current = s;
      setLive(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play(); } });
    } catch {
      setErr("The camera did not open. Allow the camera for this site, or pick a photo instead.");
      file.current?.click();
    }
  }

  function take() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    setShot(shrink(v, v.videoWidth, v.videoHeight));
    stop();
  }

  function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || !f.type.startsWith("image/")) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { setShot(shrink(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(url); };
    img.onerror = () => { setErr("That file is not a photo."); URL.revokeObjectURL(url); };
    img.src = url;
  }

  return (
    <div ref={box} className="col-span-full">
      <span className={labelCls}>Visitor photo</span>
      <input type="hidden" name={name} value={shot} />
      <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" onChange={picked} aria-label="Pick a photo" />
      <div className="flex flex-wrap items-end gap-3">
        {live ? (
          <>
            <video ref={video} playsInline muted className="h-40 w-auto rounded-md border border-cx-line bg-black" />
            <button type="button" onClick={take} className={btnGhost}>Take photo</button>
            <button type="button" onClick={stop} className={btnGhost}>Cancel</button>
          </>
        ) : shot ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot} alt="Visitor photo taken" className="h-40 w-auto rounded-md border border-cx-line" />
            <button type="button" onClick={open} className={btnGhost}>Retake</button>
            <button type="button" onClick={() => setShot("")} className={btnGhost}>Remove</button>
          </>
        ) : (
          <button type="button" onClick={open} className={btnGhost}>Open camera</button>
        )}
      </div>
      {err && <p role="alert" className="mt-1 text-[12.5px] text-cx-bad">{err}</p>}
    </div>
  );
}
