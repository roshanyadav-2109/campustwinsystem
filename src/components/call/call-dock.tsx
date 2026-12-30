"use client";
import { useEffect, useRef, useState } from "react";
import { PhoneCall } from "@/phone/call";
import { CallCorner } from "./corner";
import { useCall, type CallFor } from "./use-call";

// The call lives in the frame of the app, so it goes on while the person moves from page to page. The phone button in the top bar opens it.
export const OPEN_CALL = "ct-open-call";
export function CallDock({ phone, ...who }: CallFor & { phone: boolean }) {
  const c = useCall(who), [open, setOpen] = useState(false), [small, setSmall] = useState(false), now = useRef(c);
  useEffect(() => { now.current = c; });
  useEffect(() => {
    const go = () => { setOpen(true); setSmall(false); if (!now.current.on) { now.current.setNote(""); if (now.current.straight) void now.current.call(); } };
    const t = setTimeout(() => { if (location.hash === "#call") { history.replaceState(null, "", location.pathname + location.search); setOpen(true); } }, 0);
    addEventListener(OPEN_CALL, go); return () => { clearTimeout(t); removeEventListener(OPEN_CALL, go); };
  }, []);
  // a call that ended by itself says why; one the person ended closes
  const was = useRef(false);
  useEffect(() => { const ended = was.current && !c.on; was.current = c.on; if (!ended || c.note) return; const t = setTimeout(() => setOpen(false), 0); return () => clearTimeout(t); }, [c.on, c.note]);
  if (!open) return null;
  return phone ? <PhoneCall c={c} small={small} setSmall={setSmall} onClose={() => setOpen(false)} /> : <CallCorner c={c} onClose={() => setOpen(false)} />;
}
