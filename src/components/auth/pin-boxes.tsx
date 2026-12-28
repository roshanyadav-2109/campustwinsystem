"use client";
import { useEffect, useRef } from "react";
import { Dots } from "@/components/auth/dots";
// A 6-digit PIN. On a phone or tablet: six dots and our own big number keys, like unlocking the phone (owner, 28 Dec 2026); on
// a computer: six big boxes (typing moves on, Backspace moves back, a pasted PIN fills them all). onFull runs on the sixth digit.
// The message and the working dots have their own line, so nothing moves when they come. `corner`: what sits at the left of 0 on the keys (Forgot PIN, Back).
export function PinBoxes({ value, onChange, onFull, id = "pin", label, corner, error, busy }: { value: string; onChange: (v: string) => void; onFull?: () => void; id?: string; label?: string; corner?: { text: string; onClick: () => void }; error?: string | null; busy?: string | false }) {
  const boxes = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const at = (i: number) => document.getElementById(`${id}-${i}`) as HTMLInputElement | null;
  const set = (d: string) => { onChange(d); if (d.length === 6 && onFull) setTimeout(onFull, 0); };
  const put = (v: string, focus: number) => { set(v.replace(/\D/g, "").slice(0, 6)); at(Math.min(focus, 5))?.focus(); };
  const press = (k: string) => { if (k === "Backspace") onChange(value.slice(0, -1)); else if (value.length < 6 && !busy) set(value + k); };
  // a tablet with a keyboard: its digits work with the number keys on the screen
  const pad = useRef<HTMLDivElement>(null);
  const latest = useRef(press);
  useEffect(() => { latest.current = press; });
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (pad.current?.offsetParent && !e.ctrlKey && !e.metaKey && (/^\d$/.test(e.key) || e.key === "Backspace")) latest.current(e.key); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const line = busy ? <span className="flex items-center justify-center"><Dots /><span className="sr-only">{busy}</span></span> : error;
  const LINE = "flex h-6 items-center justify-center text-[14px] font-medium text-[#b00012]";
  const KEY = "flex aspect-square items-center justify-center rounded-full";
  return (
    <>
      <div ref={pad} className="ct-pad" role="group" aria-label={label ?? "PIN, 6 digits"}>
        <p className="flex justify-center gap-[18px]" role="status" aria-label={`${value.length} of 6 digits`}>
          {boxes.map((c, i) => <i key={i} className="h-[15px] w-[15px] rounded-full border-[1.7px] border-[var(--auth,#17181b)] transition-colors" style={c ? { background: "var(--auth, #17181b)" } : undefined} />)}
        </p>
        <p role={error ? "alert" : "status"} className={`mt-2 ${LINE} ${busy ? "!text-[#17181b]" : ""}`}>{line}</p>
        <div className="ct-keys mt-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "corner", "0", "Backspace"].map((k) => k === "corner" ? (
            corner ? <button key={k} type="button" onClick={corner.onClick} className={`${KEY} text-[14px] font-semibold`}>{corner.text}</button> : <span key={k} />
          ) : k === "Backspace" ? (
            <button key={k} type="button" aria-label="Delete the last digit" onClick={() => press(k)} className={`${KEY} active:opacity-50`}>
              <svg aria-hidden width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7zM12 9.5l5 5M17 9.5l-5 5" /></svg>
            </button>
          ) : <button key={k} type="button" onClick={() => press(k)} className={`${KEY} bg-[#f3f4f6] text-[29px] font-medium transition-colors active:bg-[color-mix(in_srgb,var(--auth,#17181b)_22%,white)]`}>{k}</button>)}
        </div>
      </div>
      <div className="ct-boxes mx-auto w-full max-w-[372px] gap-2" role="group" aria-label={label ?? "PIN, 6 digits"}>
        {boxes.map((c, i) => (
          <input key={i} id={`${id}-${i}`} type="password" inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={1} value={c} autoFocus={i === 0}
            aria-label={`Digit ${i + 1} of 6`}
            className="h-[70px] w-0 min-w-0 flex-1 rounded-[16px] bg-[#f3f4f6] p-0 text-center text-[34px] font-semibold text-[#17181b] outline-none focus:bg-white focus:shadow-[inset_0_0_0_2px_var(--auth,#17181b)]"
            onChange={(e) => { const d = e.target.value.replace(/\D/g, ""); if (!d) return; put(value.slice(0, i) + d + value.slice(i + d.length), i + d.length); }}
            onKeyDown={(e) => { if (e.key === "Backspace") { e.preventDefault(); const cut = c ? i : Math.max(0, i - 1); put(value.slice(0, cut) + value.slice(cut + 1), cut); } else if (e.key === "ArrowLeft") at(i - 1)?.focus(); else if (e.key === "ArrowRight") at(i + 1)?.focus(); }}
            onPaste={(e) => { e.preventDefault(); put(e.clipboardData.getData("text"), 5); }} />
        ))}
      </div>
      <p role={error ? "alert" : "status"} className={`ct-typed-line mt-3 ${LINE} ${busy ? "!text-[#17181b]" : ""}`}>{line}</p>
    </>
  );
}
