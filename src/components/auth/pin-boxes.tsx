"use client";
// Six boxes for the six digits: typing moves on, Backspace moves back, a pasted PIN fills them all; onFull runs on the sixth.
export function PinBoxes({ value, onChange, onFull, id = "pin", label }: { value: string; onChange: (v: string) => void; onFull?: () => void; id?: string; label?: string }) {
  const boxes = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const at = (i: number) => document.getElementById(`${id}-${i}`) as HTMLInputElement | null;
  const put = (v: string, focus: number) => { const d = v.replace(/\D/g, "").slice(0, 6); onChange(d); at(Math.min(focus, 5))?.focus(); if (d.length === 6 && onFull) setTimeout(onFull, 0); };
  return (
    <div className="flex gap-2" role="group" aria-label={label ?? "PIN, 6 digits"}>
      {boxes.map((c, i) => (
        <input key={i} id={`${id}-${i}`} type="password" inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={1} value={c} autoFocus={i === 0}
          aria-label={`Digit ${i + 1} of 6`}
          className="h-12 w-11 rounded-[8px] border-[1.5px] border-[#17181b] bg-white text-center text-[20px] font-semibold text-[#17181b] outline-none focus:outline-2 focus:outline-offset-1 focus:outline-[#17181b]"
          onChange={(e) => { const d = e.target.value.replace(/\D/g, ""); if (!d) return; put(value.slice(0, i) + d + value.slice(i + d.length), i + d.length); }}
          onKeyDown={(e) => { if (e.key === "Backspace") { e.preventDefault(); const cut = c ? i : Math.max(0, i - 1); put(value.slice(0, cut) + value.slice(cut + 1), cut); } else if (e.key === "ArrowLeft") at(i - 1)?.focus(); else if (e.key === "ArrowRight") at(i + 1)?.focus(); }}
          onPaste={(e) => { e.preventDefault(); put(e.clipboardData.getData("text"), 5); }} />
      ))}
    </div>
  );
}
