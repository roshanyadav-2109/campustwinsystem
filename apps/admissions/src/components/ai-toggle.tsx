"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { toggleAi } from "@/app/(app)/actions";
import { Icon } from "@/components/icons";

/** On and off for one AI feature (owner, 28 Dec 2026). With money in the wallet it simply switches. With an empty wallet it slides on and the recharge sheet
 *  opens: closing the sheet slides it back, a recharge keeps it on (it starts once the money is added). `children` is that recharge form. */
export function AiToggle({ f, name, on, waiting, funded, children }: { f: string; name: string; on: boolean; waiting: boolean; funded: boolean; children: React.ReactNode }) {
  const [want, setWant] = useState<boolean | null>(null), [open, setOpen] = useState(false), [error, setError] = useState(""), [busy, go] = useTransition();
  const box = useRef<HTMLDialogElement>(null), sent = useRef(false), id = useId(), server = on || waiting, [seen, setSeen] = useState(server), shown = want ?? server;
  // the choice made here holds until the page says the same
  if (seen !== server) { setSeen(server); setWant(null); }
  useEffect(() => { if (open && !box.current?.open) box.current?.showModal(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const saved = () => { sent.current = true; box.current?.close(); };
    window.addEventListener("eternity:toast", saved);
    return () => window.removeEventListener("eternity:toast", saved);
  }, [open]);
  const set = (v: boolean) => {
    setWant(v); setError("");
    go(async () => { const r = await toggleAi(f, v); if (r?.error) { setError(r.error); setWant(null); } else if (r?.ok) window.dispatchEvent(new CustomEvent("eternity:toast", { detail: r.ok })); });
  };
  const click = () => { if (shown) set(false); else if (funded) set(true); else { sent.current = false; setWant(true); setOpen(true); } };
  const closed = () => { setOpen(false); if (!sent.current) setWant(null); };
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" role="switch" aria-checked={shown} aria-label={name} disabled={busy} onClick={click} className="ai-switch" data-wait={(shown && !on && !funded) || undefined}><span /></button>
      {error && <span role="alert" className="mt-1 text-[12.5px] text-cx-bad">{error}</span>}
      {open && createPortal(
        <dialog ref={box} className="sheet text-cx-text" aria-labelledby={id} onClose={closed} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
          <div className="flex h-full max-h-[inherit] flex-col text-left">
            <div className="flex shrink-0 items-center justify-between gap-4 px-5 pb-3 pt-4">
              <h2 id={id} className="text-[18px] font-semibold tracking-[-0.01em]">Recharge to use {name}</h2>
              <button type="button" aria-label="Cancel" onClick={() => box.current?.close()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#dc2626] text-white hover:bg-[#b91c1c]"><Icon name="x" size={14} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-1">{children}</div>
          </div>
        </dialog>, document.body)}
    </span>
  );
}
