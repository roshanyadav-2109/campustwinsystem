"use client";
import { useEffect, useRef, useState, useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/components/action-form";

type Msg = { id: number; mine: boolean; sender: string; sender_id: number; body: string; at: string };
type Act = (prev: ActionResult, f: FormData) => Promise<ActionResult>;

function SendButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="rounded-md bg-cx-text px-4 py-2 text-[13.5px] font-medium text-white disabled:opacity-50">{pending ? "Sending" : "Send"}</button>;
}

// A conversation that polls only while the tab is open and visible; the interval backs off when nothing new arrives.
export function ChatThread({ thread, initial, send, report, block, canBlockId }: { thread: number; initial: Msg[]; send: Act; report: Act; block: Act; canBlockId: number | null }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const last = useRef(initial.length ? initial[initial.length - 1].id : 0);
  const box = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [reporting, setReporting] = useState<number | null>(null);
  const [state, run] = useActionState(async (prev: ActionResult, f: FormData) => {
    const r = await send(prev, f);
    if (!r?.error) { form.current?.reset(); void poll(); }
    return r;
  }, null);
  const [rstate, rrun] = useActionState(async (prev: ActionResult, f: FormData) => { const r = await report(prev, f); if (!r?.error) setReporting(null); return r; }, null);
  const [bstate, brun] = useActionState(block, null);

  async function poll() {
    try {
      const r = await fetch(`/api/chat?thread=${thread}&after=${last.current}`, { cache: "no-store" });
      if (!r.ok) return false;
      const rows = (await r.json()) as Msg[];
      if (rows.length) { last.current = rows[rows.length - 1].id; setMsgs((m) => [...m, ...rows]); return true; }
    } catch { /* offline: try again later */ }
    return false;
  }
  useEffect(() => {
    let stop = false, wait = 4000, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") { const got = await poll(); wait = got ? 4000 : Math.min(wait * 1.5, 30000); }
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, wait);
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs.length]);

  return (
    <div className="flex h-[70vh] flex-col rounded-[10px] border border-cx-line bg-cx-card">
      <div ref={box} className="flex-1 space-y-3 overflow-y-auto p-4">
        {msgs.length === 0 && <p className="py-10 text-center text-[13.5px] text-cx-muted">Say hello.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-lg px-3 py-2 text-[14px] ${m.mine ? "bg-cx-text text-white" : "bg-cx-bg text-cx-text"}`}>
              {!m.mine && <p className="text-[12px] font-medium opacity-70">{m.sender}</p>}
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
              {!m.mine && (
                <button type="button" onClick={() => setReporting(m.id)} className="mt-1 text-[11.5px] underline opacity-60 hover:opacity-100">Report</button>
              )}
            </div>
          </div>
        ))}
      </div>
      {reporting && (
        <form action={rrun} className="flex flex-wrap items-center gap-2 border-t border-cx-line bg-cx-bg px-4 py-2">
          <input type="hidden" name="message" value={reporting} />
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-cx-muted">What is wrong with this message? <input name="reason" required maxLength={300} placeholder="What is wrong with this message?" className="min-w-[200px] flex-1 rounded-md border border-cx-line px-3 py-1.5 text-[13.5px]" /></label>
          <button className="rounded-md border border-cx-line px-3 py-1.5 text-[13px]">Report to the office</button>
          <button type="button" onClick={() => setReporting(null)} className="text-[13px] text-cx-muted">Cancel</button>
          {rstate?.error && <p className="w-full text-[13px] text-cx-bad">{rstate.error}</p>}
        </form>
      )}
      <form ref={form} action={run} className="flex items-end gap-2 border-t border-cx-line p-3">
        <input type="hidden" name="thread" value={thread} />
        <label className="block text-[12.5px] text-cx-muted">Write a message <textarea name="body" rows={2} required maxLength={2000} placeholder="Write a message" className="flex-1 rounded-md border border-cx-line px-3 py-2 text-[14px]" /></label>
        <SendButton />
      </form>
      {state?.error && <p role="alert" className="px-4 pb-2 text-[13px] text-cx-bad">{state.error}</p>}
      {canBlockId && (
        <form action={brun} className="border-t border-cx-line px-4 py-2 text-right">
          <input type="hidden" name="member" value={canBlockId} /><input type="hidden" name="do" value="block" />
          <button className="text-[12.5px] text-cx-muted underline hover:text-cx-bad">Block this person</button>
          {bstate?.error && <span className="ml-2 text-[12.5px] text-cx-bad">{bstate.error}</span>}
        </form>
      )}
    </div>
  );
}
