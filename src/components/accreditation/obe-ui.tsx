"use client";
import { useMemo, useState, useTransition } from "react";
import qrcode from "qrcode-generator";
import { Notice, State } from "@/components/student/records";
import { Note } from "@/ui/parts";

// Small shared pieces for the OBE screens.
export type Msg = { ok: boolean; text: string } | null;
export type Res = { ok: boolean; message?: string; error?: string };

/** What was said after an action: a problem stands on the page, the rest goes by itself. */
export function Said({ msg, onClose }: { msg: Msg; onClose: () => void }) {
  return <>{msg && !msg.ok && <div className="mb-4"><Note ok={false}>{msg.text}</Note></div>}<Notice said={msg?.ok ? msg : null} onClose={onClose} /></>;
}

// run a server action, show its message, then refresh
// Pass `setMsg` from a useState declared earlier when the component's own loaders need to set the message
// before this hook is called; otherwise the hook keeps its own message state.
export function useRun(after?: () => void | Promise<void>, outerSetMsg?: (m: Msg) => void) {
  const [ownMsg, setOwnMsg] = useState<Msg>(null);
  const msg = ownMsg;
  const setMsg = outerSetMsg ?? setOwnMsg;
  const [pending, start] = useTransition();
  const run = (p: Promise<Res>, okText?: string) => start(async () => {
    const r = await p;
    setMsg(r.ok ? (okText || r.message ? { ok: true, text: okText ?? r.message ?? "Saved." } : null) : { ok: false, text: r.error ?? "Failed." });
    if (r.ok && after) await after();
  });
  return { msg, setMsg, pending, start, run };
}

/** Reached its target: the sign; below it: a mark and the word. */
export const Met = ({ met }: { met: boolean | null }) => (met == null ? <State kind="word" word="Not measured" /> : met ? <State kind="ok" word="Target met" /> : <State kind="act" word="Below" />);

export const lv = (v: number | null | undefined) => (v == null ? "" : Number(v).toFixed(2).replace(/\.?0+$/, "") || "0");

export function Qr({ text, size = 132 }: { text: string; size?: number }) {
  const { d, n } = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg role="img" aria-label="QR code of the survey link" viewBox={`-2 -2 ${n + 4} ${n + 4}`} width={size} height={size} className="rounded-sm bg-white" shapeRendering="crispEdges">
      <path d={d} fill="#000" />
    </svg>
  );
}

// a small CSV reader: quoted fields, commas or tabs
export function parseCsv(text: string): string[][] {
  const sep = text.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.replace(/^﻿/, "").trim())).filter((r) => r.some((c) => c !== ""));
}
