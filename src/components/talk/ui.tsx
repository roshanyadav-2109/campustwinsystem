"use client";
// TALK's shared pieces, built from the design's Kit (eternity-plans/design/talk.html). Class names are the design's own
// (scoped under .tk by talk.css), so every piece renders exactly as in the Kit.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Ic, type IconName } from "@/components/talk/icons";

/* ---------- people: one colour per person from their name; initials in dark or white by contrast ---------- */
const AVC = ["#c8607a", "#3fa79a", "#d49a3e", "#4f9fd1", "#9bb04a", "#8f73cf", "#d9775f", "#5fb98c", "#c9ad4a", "#9b5f9e"];
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => { const v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const inkOn = (h: string) => { const L = lum(h); return (L + 0.05) / (0.0105 + 0.05) > 1.05 / (L + 0.05) ? "#0f0f0f" : "#ffffff"; };
export const initials = (n: string) => {
  const w = (n || "?").replace(/^((Prof|Dr|Mr|Mrs|Ms|Mx|Shri|Smt|Sri|Kum)\.?\s+)+/i, "").split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "?") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
};
export const avColor = (n: string) => { let h = 7; for (const c of n || "") h = (h * 41 + c.charCodeAt(0)) | 0; return AVC[Math.abs(h) % AVC.length]; };
export function Av({ n, s = 24, photo, className = "" }: { n: string; s?: number; photo?: string | null; className?: string }) {
  if (photo) return <img className={`av ${className}`} src={photo} alt="" width={s} height={s} style={{ width: s, height: s, objectFit: "cover" }} title={n} />;
  const bg = avColor(n);
  return <span className={`av ${className}`} style={{ width: s, height: s, fontSize: Math.round(s * 0.4), background: bg, color: inkOn(bg) }} title={n}>{initials(n)}</span>;
}
export function Avs({ names, s = 26 }: { names: string[]; s?: number }) {
  return <span className="avs">{names.slice(0, 5).map((n, i) => <Av key={n + i} n={n} s={s} />)}</span>;
}

/* ---------- category and space squares ---------- */
const CAT_BY_NAME: Record<string, string> = {
  academics: "#5a9fd6", exams: "#e0745a", "hostel and campus life": "#3ab0a8", placements: "#d6a24a", "clubs and events": "#8f8fd6",
  announcements: "#9a9a9a", general: "#8fb85a",
};
const CAT_LIST = ["#5a9fd6", "#e0745a", "#3ab0a8", "#d6a24a", "#8f8fd6", "#9a9a9a", "#8fb85a"];
export const catColor = (name: string, id = 0) => CAT_BY_NAME[(name || "").toLowerCase()] ?? CAT_LIST[Math.abs(id) % CAT_LIST.length];
/** a space's square: courses blue (academics), classes grey (notices), campuses green (general) */
export const spaceColor = (kind: string) => (kind === "course" ? "#5a9fd6" : kind === "class" ? "#9a9a9a" : "#8fb85a");
export function Sq({ c, s = 10 }: { c: string; s?: number }) {
  return <span className="sq" style={{ background: c, width: s, height: s }} />;
}

/* ---------- messages: five types, told apart by icon, a muted icon colour and a faint border tint ---------- */
export type MsgType = "err" | "warn" | "off" | "info" | "ok";
export const MT: Record<MsgType, [IconName, string, string]> = {
  err: ["alert", "#ff4e45", "Couldn’t load."], warn: ["warn", "#f2c744", "Check this."], off: ["cloudoff", "#aaaaaa", "You’re offline."],
  info: ["info", "#3ea6ff", "Note."], ok: ["solved", "#2ba640", "Saved."],
};
const rgba = (h: string, a: number) => `rgba(${parseInt(h.substr(1, 2), 16)},${parseInt(h.substr(3, 2), 16)},${parseInt(h.substr(5, 2), 16)},${a})`;
export function MsgBox({ type, detail, lead, action, inline = false }: { type: MsgType; detail: React.ReactNode; lead?: string; action?: React.ReactNode; inline?: boolean }) {
  const [icn, c, w] = MT[type];
  const body = (
    <>
      <span className="mi" style={{ color: c, display: "inline-grid" }}><Ic k={icn} s={18} /></span>
      <span><b style={{ color: "var(--ink)", fontWeight: 600 }}>{lead || w}</b> <span className="sub" style={{ color: "var(--sec)" }}>{detail}</span></span>
      {action}
    </>
  );
  return inline
    ? <div className="inline-msg" role="status">{body}</div>
    : <div className="banner" role={type === "err" ? "alert" : "status"} style={{ boxShadow: `inset 0 0 0 1px ${rgba(c, 0.22)}` }}>{body}</div>;
}

/* ---------- change: arrow by direction, colour by meaning (downIsGood flips it) ---------- */
export function Chg({ t, downIsGood = false }: { t: string; downIsGood?: boolean }) {
  const v = t.trim(), neg = /^[−-]/.test(v), pos = /^\+/.test(v), flat = !neg && !pos;
  const good = flat ? null : pos !== downIsGood;
  return (
    <span className={`chg ${flat ? "flat" : good ? "good" : "bad"}`}>
      {!flat && <Ic k={pos ? "up" : "dn"} s={12} />}{v.replace(/^[+−-]/, "")}
    </span>
  );
}
/** "+6", "−1.1 h", "0" from two numbers */
export function delta(now: number | null | undefined, before: number | null | undefined, unit = "", digits = 0): string {
  if (now == null || before == null) return "0";
  const d = Number((now - before).toFixed(digits));
  if (!d) return "0";
  return (d > 0 ? "+" : "−") + Math.abs(d).toFixed(digits) + unit;
}

/* ---------- toggle and checkbox ---------- */
export function Tog({ on, onChange, lock = false, label }: { on: boolean; onChange?: (v: boolean) => void; lock?: boolean; label?: string }) {
  return (
    <button type="button" className={`toggle${on ? " on" : ""}${lock ? " is-off" : ""}`} role="switch" aria-checked={on} aria-label={label}
      disabled={lock} onClick={() => onChange?.(!on)} />
  );
}

/* ---------- empty and loading ---------- */
export function Empty({ t, sub, btn }: { t: string; sub?: string; btn?: React.ReactNode }) {
  return (
    <div className="in" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "64px 24px", textAlign: "center" }}>
      <span style={{ width: 48, height: 48, borderRadius: "50%", background: "var(--t1)", color: "var(--ter)", display: "grid", placeItems: "center" }}><Ic k="chat" s={22} /></span>
      <div style={{ fontSize: 15 }}>{t}</div>
      {sub && <div className="ter" style={{ fontSize: 13 }}>{sub}</div>}
      {btn}
    </div>
  );
}
export function SkelRows({ n = 4 }: { n?: number }) {
  const W = [70, 55, 82, 48, 64, 58];
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <div className="trow" key={i} aria-hidden="true">
          <div><div className="skel" style={{ height: 16, width: `${W[i % W.length]}%` }} /><div className="skel" style={{ height: 12, width: "30%", marginTop: 10 }} /></div>
          <div className="wide-cell" style={{ display: "flex", gap: 0 }}><span className="skel" style={{ width: 26, height: 26, borderRadius: "50%" }} /><span className="skel" style={{ width: 26, height: 26, borderRadius: "50%", marginLeft: -6 }} /></div>
          <div className="skel wide-cell" style={{ height: 14, width: 28, justifySelf: "end" }} />
          <div className="skel wide-cell" style={{ height: 14, width: 36, justifySelf: "end" }} />
          <div className="skel" style={{ height: 14, width: 30, justifySelf: "end" }} />
        </div>
      ))}
    </>
  );
}

/* ---------- times and numbers ---------- */
export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  const d = new Date(iso);
  return day(iso) + (d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "15 Sep", as in the design (the browser's own short months differ: "Sept") */
export const day = (iso: string | Date) => { const d = new Date(iso); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const fmtN = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
export const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

/* ---------- toasts: one at a time, bottom centre, 3.2 s ---------- */
type ToastMsg = { id: number; text: string; type?: MsgType; undo?: () => void };
const ToastCtx = createContext<(text: string, o?: { type?: MsgType; undo?: () => void }) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [m, setM] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, o: { type?: MsgType; undo?: () => void } = {}) => {
    if (timer.current) clearTimeout(timer.current);
    setM({ id: Date.now(), text, type: o.type ?? "ok", undo: o.undo });
    timer.current = setTimeout(() => setM(null), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {m && (
        <div className="toast" key={m.id} role="status">
          {m.type && <span style={{ color: MT[m.type][1], display: "inline-grid" }}><Ic k={MT[m.type][0]} s={18} /></span>}
          <span>{m.text}</span>
          {m.undo && <button onClick={() => { m.undo?.(); setM(null); }}>Undo</button>}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ---------- layer: one modal (with scrim) or one panel (closes on an outside click) at a time ---------- */
type LayerKind = "modal" | "panel";
const LayerCtx = createContext<{ open: (node: React.ReactNode, kind?: LayerKind) => void; close: () => void }>({ open: () => {}, close: () => {} });
export const useLayer = () => useContext(LayerCtx);
export function LayerHost({ children }: { children: React.ReactNode }) {
  const [layer, setLayer] = useState<{ node: React.ReactNode; kind: LayerKind } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setLayer(null), []);
  const open = useCallback((node: React.ReactNode, kind: LayerKind = "modal") => setLayer({ node, kind }), []);
  useEffect(() => {
    if (!layer) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setLayer(null); };
    const down = (e: MouseEvent) => { if (layer.kind === "panel" && box.current && !box.current.contains(e.target as Node)) setLayer(null); };
    window.addEventListener("keydown", key);
    const t = setTimeout(() => document.addEventListener("mousedown", down), 0);
    return () => { window.removeEventListener("keydown", key); document.removeEventListener("mousedown", down); clearTimeout(t); };
  }, [layer]);
  return (
    <LayerCtx.Provider value={{ open, close }}>
      {children}
      {layer && (
        <div ref={box}>
          {layer.kind === "modal" && <div className="scrim" onClick={close} />}
          {layer.node}
        </div>
      )}
    </LayerCtx.Provider>
  );
}
export function Modal({ title, wide = false, children, foot, alert = false }: { title: string; wide?: boolean; children: React.ReactNode; foot?: React.ReactNode; alert?: boolean }) {
  const { close } = useLayer();
  return (
    <div className={`modal${wide ? " wide" : ""}`} role={alert ? "alertdialog" : "dialog"} aria-label={title}>
      <div className="mh"><h2>{title}</h2><button className="ib" onClick={close} aria-label="Close"><Ic k="close" /></button></div>
      <div className="mb">{children}</div>
      {foot && <div className="mf">{foot}</div>}
    </div>
  );
}
