"use client";
import { useMemo, useState, useTransition } from "react";
import qrcode from "qrcode-generator";

// Small shared pieces for the OBE screens.
export type Msg = { ok: boolean; text: string } | null;
export type Res = { ok: boolean; message?: string; error?: string };

export function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>;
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

// status by dot and word, never colour alone
export function Met({ met }: { met: boolean | null }) {
  if (met == null) return <span className="text-ink-500">not measured</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${met ? "bg-up" : "bg-down"}`} />
      {met ? "met" : "below target"}
    </span>
  );
}

export const lv = (v: number | null | undefined) => (v == null ? "-" : Number(v).toFixed(2).replace(/\.?0+$/, "") || "0");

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

export const th = "py-1 pr-2 text-left font-medium";
