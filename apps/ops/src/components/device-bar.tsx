"use client";
import { useEffect, useRef, useTransition } from "react";
import { endShift } from "@/app/device/actions";

// Shown on a registered tablet (0986): who is signed in, End shift, and the screen locks itself after `idle` minutes with no touch.
export function DeviceBar({ name, person, idle }: { name: string; person: string; idle: number }) {
  const last = useRef(Date.now());
  const [busy, start] = useTransition();
  const finish = (why: "shift" | "idle") => start(async () => { const r = await endShift(why); window.location.assign(r.go ?? "/device"); });
  useEffect(() => {
    const touch = () => { last.current = Date.now(); };
    const evs = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => { if (Date.now() - last.current > idle * 60000) { clearInterval(t); finish("idle"); } }, 5000);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle]);
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-[14px] bg-cx-block px-4 py-2 text-[14px] print:hidden">
      <span className="truncate text-cx-text-2">{name}, <span className="font-medium text-cx-text">{person}</span></span>
      <button type="button" disabled={busy} onClick={() => finish("shift")} className="h-10 shrink-0 rounded-[10px] border border-cx-line-strong bg-white px-4 text-[14px] font-semibold disabled:opacity-60">End shift</button>
    </div>
  );
}
