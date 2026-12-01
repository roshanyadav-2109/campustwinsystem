"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inputCls, labelCls } from "@/components/ui";
import { doorScan } from "../actions";

// Library door: a card reader (or a person typing) enters the member's code; first scan = in, next scan = out.
export function DoorClient({ branch }: { branch: number }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const go = (code: string) => start(async () => {
    if (!code.trim()) return;
    const r = await doorScan(branch, code);
    setMsg(r.ok ? { tone: "ok", text: `${r.data.name}${r.data.detail ? ` (${r.data.detail})` : ""}: ${r.data.direction === "in" ? "in" : "out"}` } : { tone: "bad", text: r.error });
    if (ref.current) { ref.current.value = ""; ref.current.focus(); }
    if (r.ok) router.refresh();
  });
  return (
    <div className="max-w-md">
      <label className={labelCls} htmlFor="door">Scan the ID card, or type the admission number or staff code, then Enter</label>
      <input id="door" ref={ref} autoFocus autoComplete="off" disabled={pending} className={`${inputCls} h-11 text-[16px]`}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go((e.target as HTMLInputElement).value); } }} />
      {msg && <p role="status" className={`mt-2 text-[15px] font-medium ${msg.tone === "ok" ? "text-cx-ok" : "text-cx-bad"}`}>{msg.text}</p>}
    </div>
  );
}
