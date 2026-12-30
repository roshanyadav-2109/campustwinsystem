"use client";
import { SheetFrame } from "@/components/sheet";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { btnGhost } from "@/components/ui";

// A button that opens a side sheet (from below on a phone). Forms live in here, so pages stay clean; it closes by itself once a form in it has saved.
// `apart`: the button stands inside another form, so the sheet is put at the end of the page (a form may not sit in a form).
export function Panel({ button, title, className = btnGhost, wide, label, apart, start, children }: { /** open as the page opens */ start?: boolean; button: React.ReactNode; title: string; className?: string; wide?: boolean; label?: string; apart?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId(), [up, setUp] = useState(false);
  useEffect(() => {
    const saved = () => { if (box.current?.open) box.current.close(); };
    window.addEventListener("eternity:toast", saved);
    return () => window.removeEventListener("eternity:toast", saved);
  }, []);
  useEffect(() => { if (start && box.current && !box.current.open) box.current.showModal(); }, [start]);
  const sheet = (
    <dialog ref={box} className="sheet text-cx-text" data-wide={wide || undefined} aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <SheetFrame id={id} title={title} onClose={() => box.current?.close()}>{children}</SheetFrame>
    </dialog>
  );
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={label} title={label} className={className} onClick={() => { if (apart) flushSync(() => setUp(true)); box.current?.showModal(); }}>{button}</button>
      {!apart ? sheet : up && createPortal(sheet, document.body)}
    </>
  );
}
