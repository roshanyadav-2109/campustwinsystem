"use client";
import { Icon } from "@/components/icons";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { btnGhost } from "@/components/ui";

// A button that opens a side sheet (from below on a phone). Forms live in here, so pages stay clean; it closes by itself once a form in it has saved.
// `apart`: the button stands inside another form, so the sheet is put at the end of the page (a form may not sit in a form).
export function Panel({ button, title, className = btnGhost, wide, label, apart, children }: { button: React.ReactNode; title: string; className?: string; wide?: boolean; label?: string; apart?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId(), [up, setUp] = useState(false);
  useEffect(() => {
    const saved = () => { if (box.current?.open) box.current.close(); };
    window.addEventListener("eternity:toast", saved);
    return () => window.removeEventListener("eternity:toast", saved);
  }, []);
  const sheet = (
    <dialog ref={box} className="sheet text-cx-text" data-wide={wide || undefined} aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="flex h-full max-h-[inherit] flex-col text-left whitespace-normal">
        <div className="flex shrink-0 items-center justify-between gap-4 px-5 pb-3 pt-4">
          <h2 id={id} className="text-[18px] font-semibold tracking-[-0.01em] text-cx-text">{title}</h2>
          <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#dc2626] text-white hover:bg-[#b91c1c]"><Icon name="x" size={14} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-1">{children}</div>
      </div>
    </dialog>
  );
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={label} title={label} className={className} onClick={() => { if (apart) flushSync(() => setUp(true)); box.current?.showModal(); }}>{button}</button>
      {!apart ? sheet : up && createPortal(sheet, document.body)}
    </>
  );
}
