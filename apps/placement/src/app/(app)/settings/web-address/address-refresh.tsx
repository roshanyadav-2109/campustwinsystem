"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btnGhost } from "@/components/ui";
import { checkAddress } from "./actions";

// Refresh button. While the address waits for DNS it also checks again by itself every 30 s (page visible only).
export function AddressRefresh({ auto }: { auto: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [last, setLast] = useState<Date | null>(null);
  const busy = useRef(false);
  const check = async () => {
    if (busy.current) return;
    busy.current = true;
    try { await checkAddress(); setLast(new Date()); router.refresh(); } finally { busy.current = false; }
  };
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => { if (!document.hidden) void check(); }, 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btnGhost} disabled={pending} onClick={() => start(check)}>{pending ? "Checking" : "Refresh"}</button>
      {last && <span className="text-[12.5px] text-cx-muted">Last checked {last.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>}
    </div>
  );
}
