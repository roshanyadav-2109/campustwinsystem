"use client";
import { Dots } from "@/components/auth/dots";
// A 6-digit PIN: six big boxes, typed on the phone's own number keyboard or the computer's (owner, 28 Dec 2026: no number keys of
// ours on the screen). It is ONE real field lying over six drawn boxes, so typing, delete, paste and the phone's own keyboard all
// work by themselves (separate fields cannot be deleted on many Android keyboards). onFull runs on the sixth digit.
// The message and the working dots have their own line, so nothing moves when they come.
export function PinBoxes({ value, onChange, onFull, id = "pin", label, error, busy }: { value: string; onChange: (v: string) => void; onFull?: () => void; id?: string; label?: string; error?: string | null; busy?: string | false }) {
  const type = (v: string) => { const d = v.replace(/\D/g, "").slice(0, 6); if (busy || d === value) return; onChange(d); if (d.length === 6 && onFull) setTimeout(onFull, 0); };
  const end = (el: HTMLInputElement) => el.setSelectionRange(el.value.length, el.value.length);
  return (
    <>
      <div className="group relative mx-auto w-full max-w-[372px]">
        <div aria-hidden className="flex gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={`flex h-[64px] flex-1 items-center justify-center rounded-[8px] bg-[#f3f4f6] sm:h-[70px] ${i === Math.min(value.length, 5) ? "ct-pin-now" : ""}`}>
              {i < value.length && <i className="h-3 w-3 rounded-full bg-[#17181b]" />}
            </span>
          ))}
        </div>
        <input id={`${id}-0`} type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" maxLength={6} autoFocus value={value} aria-label={label ?? "PIN, 6 digits"} aria-invalid={!!error}
          onChange={(e) => type(e.target.value)} onFocus={(e) => end(e.target)} onClick={(e) => end(e.currentTarget)}
          onPaste={(e) => { e.preventDefault(); type(e.clipboardData.getData("text")); }}
          className="absolute inset-0 h-full w-full cursor-pointer text-[16px] opacity-0" />
      </div>
      <p role={error ? "alert" : "status"} className={`mt-3 flex h-6 items-center justify-center text-[14px] font-medium ${busy ? "text-[#17181b]" : "text-[#b00012]"}`}>
        {busy ? <span className="flex items-center justify-center"><Dots /><span className="sr-only">{busy}</span></span> : error}
      </p>
    </>
  );
}
