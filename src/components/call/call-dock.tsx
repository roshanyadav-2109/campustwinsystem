"use client";
import { useEffect, useRef, useState } from "react";
import { PhoneCall } from "@/phone/call";
import { CallCorner } from "./corner";
import { useCall, type Call, type CallFor } from "./use-call";
import { useLive } from "./use-live";

// The call lives in the frame of the app, so it goes on while the person moves from page to page. The phone button in the top bar opens it.
export const OPEN_CALL = "ct-open-call";
type Dock = CallFor & { phone: boolean };
/** live: one brain hears and speaks by itself (use-live.ts); else each turn is heard, thought and spoken in steps (use-call.ts) */
export function CallDock({ live, ...p }: Dock & { live?: boolean }) { return live ? <Live {...p} /> : <Steps {...p} />; }
function Live({ phone, ...who }: Dock) { return <Frame c={useLive(who)} phone={phone} />; }
function Steps({ phone, ...who }: Dock) { return <Frame c={useCall(who)} phone={phone} />; }
function Frame({ c, phone }: { c: Call; phone: boolean }) {
  const [open, setOpen] = useState(false), [small, setSmall] = useState(false), now = useRef(c);
  useEffect(() => { now.current = c; });
  useEffect(() => {
    const go = () => { setOpen(true); setSmall(false); if (!now.current.on) { now.current.setNote(""); now.current.setEnded(null); if (now.current.straight) void now.current.call(); else now.current.lookBack(); } };
    const t = setTimeout(() => { if (location.hash === "#call") { history.replaceState(null, "", location.pathname + location.search); setOpen(true); now.current.lookBack(); } }, 0);
    addEventListener(OPEN_CALL, go); return () => { clearTimeout(t); removeEventListener(OPEN_CALL, go); };
  }, []);
  // after a call its summary stays until it is closed; a call in which nothing was asked just closes
  const was = useRef(false);
  useEffect(() => { const ended = was.current && !c.on; was.current = c.on; if (!ended || c.note || c.ended) return; const t = setTimeout(() => setOpen(false), 0); return () => clearTimeout(t); }, [c.on, c.note, c.ended]);
  if (!open) return null;
  return phone ? <PhoneCall c={c} small={small} setSmall={setSmall} onClose={() => setOpen(false)} /> : <CallCorner c={c} onClose={() => setOpen(false)} />;
}
