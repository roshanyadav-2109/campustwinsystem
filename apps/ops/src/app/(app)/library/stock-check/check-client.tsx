"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btnGhost, inputCls, labelCls } from "@/components/ui";
import { checkScan } from "../actions";

// Scan copies on the shelf one by one (reader types + Enter), or paste a list exported from a handheld RFID reader.
export function CheckClient({ check }: { check: number }) {
  const router = useRouter();
  const one = useRef<HTMLInputElement>(null);
  const many = useRef<HTMLTextAreaElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (codes: string[]) => start(async () => {
    const r = await checkScan(check, codes);
    if (!r.ok) setMsg(r.error);
    else setMsg(`${r.data.seen} seen so far.${r.data.added ? ` Added ${r.data.added}.` : " Already counted."}${r.data.unknown ? ` ${r.data.unknown} code(s) not known.` : ""}${r.data.other_branch ? ` ${r.data.other_branch} belong to another branch.` : ""}`);
    if (one.current) { one.current.value = ""; one.current.focus(); }
    if (r.ok) router.refresh();
  });
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <label className={labelCls} htmlFor="one">Scan a copy</label>
        <input id="one" ref={one} autoFocus autoComplete="off" disabled={pending} className={inputCls}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const v = (e.target as HTMLInputElement).value.trim(); if (v) send([v]); } }} />
        {msg && <p role="status" className="mt-2 text-[13.5px] text-cx-text-2">{msg}</p>}
      </div>
      <div>
        <label className={labelCls} htmlFor="many">Or paste many codes (one per line, up to 2000)</label>
        <textarea id="many" ref={many} rows={4} className={inputCls} />
        <button type="button" disabled={pending} className={`${btnGhost} mt-2`}
          onClick={() => { const list = (many.current?.value ?? "").split(/[\r\n,;\t]+/).map((x) => x.trim()).filter(Boolean); if (list.length) { send(list); if (many.current) many.current.value = ""; } }}>Add these</button>
      </div>
    </div>
  );
}
