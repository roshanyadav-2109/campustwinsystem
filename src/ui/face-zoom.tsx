"use client";
// A photo that opens big when clicked (owner, 4 Dec): the photo large in the middle of the screen with the name
// under it. Click outside, the close button or Escape closes it. Sits above a row's own link so the row still opens.
import { useEffect, useState } from "react";

export function FaceZoom({ src, name, size }: { src: string; name: string; size: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <>
      <button type="button" className="ct-face-zoom" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        aria-label={`See ${name}'s photo`} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here */}
        <img src={src} alt="" width={size} height={size} loading="lazy" className="ct-face" style={{ width: size, height: size }} />
      </button>
      {open && (
        <div className="ct-lightbox" role="dialog" aria-modal="true" aria-label={`${name}'s photo`} onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
          <figure onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the same photo, large */}
            <img src={src} alt={`${name}'s photo`} />
            <figcaption>{name}</figcaption>
            <button type="button" className="ct-lightbox-x" onClick={() => setOpen(false)} aria-label="Close">×</button>
          </figure>
        </div>
      )}
    </>
  );
}
