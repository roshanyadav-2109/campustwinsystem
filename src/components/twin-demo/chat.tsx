"use client";
// Twin AI chat for the investor demo: SCRIPTED, no model is called. Play types the person's messages into the composer, attaches
// the file chip, sends, and Twin answers with a typing indicator, short work notes, streamed text, a result card and links into
// real pages. The script follows the product and role (chat-scripts.ts). SAME FILE in CampusTwin and every Eternity app.
import { useEffect, useRef, useState } from "react";
import { Cell } from "./cell";
import { chatScript, type Card, type Turn } from "./chat-scripts";
import { demoAllowed, reduced } from "./agent";
import type { TwinCtx } from "./scenarios";

type Msg =
  | { from: "me"; text: string; file?: Turn["file"] }
  | { from: "twin"; text: string; notes: { text: string; done: boolean }[]; card?: Card; links?: Turn["links"]; shown: number; cardOn: boolean; typing: boolean };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function FileChip({ f, onRemove }: { f: NonNullable<Turn["file"]>; onRemove?: () => void }) {
  const tone = f.kind === "pdf" ? "#D7262E" : f.kind === "xlsx" ? "#1d6f42" : "#3b4049";
  return (
    <span className="twc-file">
      <span className="twc-ext" style={{ background: tone }}>{f.kind.toUpperCase()}</span>
      <span><b>{f.name}</b><small>{f.size}</small></span>
      {onRemove && <button type="button" aria-label="Remove file" onClick={onRemove}>×</button>}
    </span>
  );
}

function CardView({ c }: { c: Card }) {
  if (c.kind === "table") return (
    <div className="twc-card"><div className="twc-ct">{c.title}</div>
      <table><thead><tr>{c.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{c.rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j} className={x.startsWith("!") ? "warn" : undefined}>{x.replace(/^!/, "")}</td>)}</tr>)}</tbody></table>
      {c.foot && <div className="twc-cf">{c.foot}</div>}</div>
  );
  if (c.kind === "stats") return (
    <div className="twc-card"><div className="twc-ct">{c.title}</div>
      <div className="twc-stats">{c.items.map(([k, v]) => <div key={k}><b>{v}</b><span>{k}</span></div>)}</div>
      {c.foot && <div className="twc-cf">{c.foot}</div>}</div>
  );
  return (
    <div className="twc-card"><div className="twc-ct">{c.title}</div>
      <ol className={c.kind === "draft" ? "twc-draft" : "twc-list"}>{c.items.map((x) => <li key={x}>{x}</li>)}</ol>
      {c.foot && <div className="twc-cf">{c.foot}</div>}</div>
  );
}

export function ChatPanel({ ctx, onClose }: { ctx: TwinCtx; onClose: () => void }) {
  const script = chatScript(ctx);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<Turn["file"] | undefined>();
  const [playing, setPlaying] = useState(false);
  const run = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs]);
  useEffect(() => () => { run.current++; }, []);
  useEffect(() => { const t = box.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(160, t.scrollHeight)}px`; } }, [draft]);

  const patchLast = (f: (m: Extract<Msg, { from: "twin" }>) => Extract<Msg, { from: "twin" }>) =>
    setMsgs((all) => { const i = all.length - 1; const m = all[i]; return m && m.from === "twin" ? [...all.slice(0, i), f(m)] : all; });

  async function answer(turn: Turn, tk: number, fast: boolean) {
    const ok = () => tk === run.current;
    setMsgs((m) => [...m, { from: "twin", text: turn.reply, notes: [], shown: 0, cardOn: false, typing: true, card: turn.card, links: turn.links }]);
    await sleep(fast ? 100 : 900); if (!ok()) return;
    patchLast((m) => ({ ...m, typing: false }));
    for (const n of turn.notes ?? []) {
      patchLast((m) => ({ ...m, notes: [...m.notes, { text: n, done: false }] }));
      await sleep(fast ? 80 : 650 + n.length * 8); if (!ok()) return;
      patchLast((m) => ({ ...m, notes: m.notes.map((x, i) => (i === m.notes.length - 1 ? { ...x, done: true } : x)) }));
    }
    const words = turn.reply.split(" ");
    for (let i = 1; i <= words.length; i++) {
      if (!ok()) return;
      patchLast((m) => ({ ...m, shown: i }));
      if (!fast) await sleep(28 + Math.random() * 40);
    }
    await sleep(fast ? 50 : 250); if (!ok()) return;
    patchLast((m) => ({ ...m, cardOn: true }));
  }

  async function play() {
    if (!demoAllowed() || !script) return;
    const tk = ++run.current;
    const fast = reduced();
    setMsgs([]); setDraft(""); setFile(undefined); setPlaying(true);
    const ok = () => tk === run.current;
    try {
      for (const turn of script.turns) {
        await sleep(fast ? 200 : 700); if (!ok()) return;
        if (turn.file) { setFile(turn.file); await sleep(fast ? 100 : 600); }
        for (let i = 1; i <= turn.user.length; i++) {
          if (!ok()) return;
          setDraft(turn.user.slice(0, i));
          if (!fast) await sleep(22 + Math.random() * 38);
        }
        await sleep(fast ? 100 : 450); if (!ok()) return;
        setMsgs((m) => [...m, { from: "me", text: turn.user, file: turn.file }]);
        setDraft(""); setFile(undefined);
        await answer(turn, tk, fast);
        if (!ok()) return;
        await sleep(fast ? 300 : 1400);
      }
    } finally { if (tk === run.current) setPlaying(false); }
  }

  function stopPlay() { run.current++; setPlaying(false); setDraft(""); setFile(undefined); }

  function send() {
    const text = draft.trim();
    if (!text || playing) return;
    const tk = ++run.current;
    setMsgs((m) => [...m, { from: "me", text, file }]);
    setDraft(""); setFile(undefined);
    void answer({ user: text, reply: "This is the investor demo, so Twin answers from a prepared script here. Press Play to watch a full conversation for this role, or open Twin Agent to see it work on the real screens." }, tk, reduced());
  }

  return (
    <section className="twd-panel twc twd-live" aria-label="Twin AI" role="dialog">
      <style>{CHAT_CSS}</style>
      <div className="twd-hd">
        <Cell size={38} live />
        <div><b>Twin AI</b><span>{script?.title ?? "Ask about your institution"}</span></div>
        <button type="button" className="twd-x" aria-label="Close" onClick={() => { stopPlay(); onClose(); }}>×</button>
      </div>
      <div className="twd-body twc-list-wrap" ref={list} aria-live="polite">
        {msgs.length === 0 && (
          <div className="twc-empty">
            <Cell size={54} live />
            <p>Press Play to watch Twin work through a real task for this role.</p>
            <button type="button" className="twd-play" onClick={() => void play()} disabled={!script}>Play</button>
          </div>
        )}
        {msgs.map((m, i) => m.from === "me" ? (
          <div key={i} className="twc-me">{m.file && <FileChip f={m.file} />}<div className="twc-bub">{m.text}</div></div>
        ) : (
          <div key={i} className="twc-twin">
            <Cell size={24} live={m.typing || m.shown < m.text.split(" ").length} />
            <div className="twc-tb">
              {m.typing && <span className="twc-dots" aria-label="Twin is typing"><i /><i /><i /></span>}
              {m.notes.map((n, j) => <div key={j} className={`twc-note${n.done ? " done" : ""}`}><span className="tk" />{n.text}</div>)}
              {m.shown > 0 && <p>{m.text.split(" ").slice(0, m.shown).join(" ")}</p>}
              {m.cardOn && m.card && <CardView c={m.card} />}
              {m.cardOn && m.links && <div className="twc-links">{m.links.map((l) => <a key={l.href} href={l.href}>{l.label} →</a>)}</div>}
            </div>
          </div>
        ))}
      </div>
      <form className="twc-comp" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {file && <div style={{ padding: "8px 10px 0" }}><FileChip f={file} onRemove={playing ? undefined : () => setFile(undefined)} /></div>}
        <textarea ref={box} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask Twin…" aria-label="Message Twin" readOnly={playing}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <div className="twc-row">
          <button type="button" className="twc-ic" aria-label="Attach a file" title="Attach a file" disabled={playing}
            onClick={() => setFile({ name: "Notes.pdf", kind: "pdf", size: "120 KB" })}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M14.5 9.5l-5.3 5.3a3.2 3.2 0 01-4.5-4.5l6-6a2.1 2.1 0 013 3l-6 6a1 1 0 01-1.5-1.5l5.3-5.3" /></svg>
          </button>
          {playing
            ? <button type="button" className="twc-play-s" onClick={stopPlay}>Stop</button>
            : <button type="button" className="twc-play-s" onClick={() => void play()} disabled={!script}>Play</button>}
          <button type="submit" className="twc-send" aria-label="Send" disabled={!draft.trim() || playing}>
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M10 16V4M4.5 9.5L10 4l5.5 5.5" /></svg>
          </button>
        </div>
      </form>
    </section>
  );
}

const CHAT_CSS = `
.twc .twd-body{background:#fafafb}
.twc-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;color:#3b4049;font-size:14px;padding:20px}
.twc-me{display:flex;flex-direction:column;align-items:flex-end;gap:6px;margin:6px 0 14px}
.twc-bub{max-width:85%;background:#16181d;color:#fff;border-radius:14px 14px 4px 14px;padding:9px 13px;font-size:14px;line-height:1.45;white-space:pre-wrap}
.twc-twin{display:flex;gap:10px;margin:6px 0 16px}
.twc-tb{flex:1;min-width:0;font-size:14px;line-height:1.5;color:#16181d}
.twc-tb p{margin:0 0 4px}
.twc-dots{display:inline-flex;gap:4px;padding:8px 0}.twc-dots i{width:6px;height:6px;border-radius:50%;background:#E8772E;animation:twc-dot 1s infinite}
.twc-dots i:nth-child(2){animation-delay:.15s}.twc-dots i:nth-child(3){animation-delay:.3s}
@keyframes twc-dot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-3px)}}
.twc-note{display:flex;align-items:center;gap:8px;font-size:12.5px;color:#6b7280;margin:2px 0}
.twc-note .tk{width:12px;height:12px;border-radius:50%;border:2px solid #E8772E;border-top-color:transparent;animation:twd-spin .8s linear infinite}
.twc-note.done .tk{animation:none;border-color:#1f9d55;background:#1f9d55}
.twc-card{margin:8px 0 4px;border:1px solid #e4e6ea;border-radius:10px;background:#fff;overflow:hidden;animation:twc-in .35s ease-out}
@keyframes twc-in{from{opacity:0;transform:translateY(6px)}}
.twc-ct{padding:9px 12px;font-size:12.5px;font-weight:600;color:#3b4049;border-bottom:1px solid #f0f1f3}
.twc-card table{width:100%;border-collapse:collapse;font-size:12.5px}
.twc-card th{text-align:left;font-weight:500;color:#6b7280;padding:6px 12px;background:#fafafb}
.twc-card td{padding:6px 12px;border-top:1px solid #f3f4f6}
.twc-card td.warn{color:#b45309;font-weight:600}
.twc-cf{padding:8px 12px;font-size:12.5px;color:#6b7280;border-top:1px solid #f0f1f3}
.twc-stats{display:grid;grid-template-columns:repeat(3,1fr)}
.twc-stats div{padding:10px 12px;border-right:1px solid #f0f1f3}.twc-stats div:last-child{border-right:0}
.twc-stats b{display:block;font-size:18px;font-weight:700}.twc-stats span{font-size:12px;color:#6b7280}
.twc-list,.twc-draft{margin:0;padding:8px 12px 8px 30px;font-size:13px;line-height:1.6}
.twc-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.twc-links a{font-size:13px;font-weight:600;color:#c95c18;text-decoration:none;border:1px solid #f3d3bb;background:#fff6ec;border-radius:7px;padding:5px 10px}
.twc-links a:hover{background:#ffeedd}
.twc-file{display:inline-flex;align-items:center;gap:9px;border:1px solid #e4e6ea;background:#fff;border-radius:9px;padding:6px 10px 6px 6px;font-size:12.5px;max-width:100%}
.twc-file b{display:block;font-weight:600;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.twc-file small{color:#6b7280}
.twc-file button{border:0;background:none;cursor:pointer;color:#6b7280;font-size:16px}
.twc-ext{display:grid;place-items:center;width:32px;height:36px;border-radius:5px;color:#fff;font-size:10px;font-weight:700}
.twc-comp{margin:0 12px 12px;border:1px solid #d9dce1;border-radius:14px;background:#fff}
.twc-comp:focus-within{border-color:#9aa0a8}
.twc-comp textarea{display:block;width:100%;resize:none;border:0;outline:0;background:transparent;padding:11px 13px 4px;font:inherit;font-size:14px;line-height:1.45;min-height:44px;max-height:160px;color:#16181d}
.twc-row{display:flex;align-items:center;gap:6px;padding:4px 8px 8px}
.twc-ic{width:32px;height:32px;border-radius:8px;border:0;background:transparent;color:#6b7280;cursor:pointer;display:grid;place-items:center}
.twc-ic:hover{background:#f2f3f5;color:#16181d}
.twc-play-s{margin-left:auto;height:30px;padding:0 12px;border-radius:8px;border:1px solid #e4e6ea;background:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.twc-send{width:32px;height:32px;border-radius:9px;border:0;background:#E8772E;color:#fff;cursor:pointer;display:grid;place-items:center}
.twc-send:disabled{background:#f1c7a7;cursor:default}
.twc .twd-foot{display:none}
@media (prefers-reduced-motion: reduce){.twc-dots i,.twc-note .tk,.twc-card{animation:none !important}}
`;
