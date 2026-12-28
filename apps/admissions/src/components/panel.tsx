"use client";
import { useEffect, useId, useRef } from "react";
import { btnGhost } from "@/components/ui";

// A button that opens a side sheet (from below on a phone). Forms live in here, so pages stay clean; it closes by itself once a form in it has saved.
export function Panel({ button, title, className = btnGhost, wide, label, children }: { button: React.ReactNode; title: string; className?: string; wide?: boolean; label?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => {
    const saved = () => { if (box.current?.open) box.current.close(); };
    window.addEventListener("eternity:toast", saved);
    return () => window.removeEventListener("eternity:toast", saved);
  }, []);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={label} title={label} className={className} onClick={() => box.current?.showModal()}>{button}</button>
      <dialog ref={box} className="sheet" data-wide={wide || undefined} aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div className="flex h-full max-h-[inherit] flex-col text-left whitespace-normal">
          <div className="flex shrink-0 items-center justify-between gap-4 px-5 pb-3 pt-4">
            <h2 id={id} className="text-[18px] font-semibold tracking-[-0.01em] text-cx-text">{title}</h2>
            <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#dc2626] text-white hover:bg-[#b91c1c]"><svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2.5 2.5l9 9M11.5 2.5l-9 9" /></svg></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-1">{children}</div>
        </div>
      </dialog>
    </>
  );
}
