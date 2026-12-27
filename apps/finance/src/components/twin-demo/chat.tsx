"use client";
// Twin AI chat for the investor demo: SCRIPTED, no model is called. It opens over the page and the second menu (full), like the
// chat apps people know, or sits beside the page (side). The questions follow the product and role (chat-scripts.ts).
// SAME FILE in CampusTwin and every Eternity app.
import { useEffect, useRef, useState } from "react";
import { Cell } from "./cell";
import { chatScript, type Card, type Turn } from "./chat-scripts";
import { demoAllowed, reduced } from "./agent";
import type { TwinCtx } from "./scenarios";

type Mine = { from: "me"; text: string; file?: Turn["file"] };
type Twins = { from: "twin"; text: string; notes: { text: string; done: boolean }[]; card?: Card; links?: Turn["links"]; shown: number; cardOn: boolean; typing: boolean };
type Msg = Mine | Twins;
type Talk = { id: string; title: string; msgs: Msg[] };

const KEPT = "twd-chat-v2";
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const settle = (m: Msg): Msg => (m.from === "me" ? m : { ...m, typing: false, shown: m.text.split(" ").length, cardOn: true, notes: m.notes.map((n) => ({ ...n, done: true })) });

function keptTalks(who: string): { talks: Talk[]; at: string } {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { who: string; talks: Talk[]; at: string } | null;
    if (k && k.who === who) return { talks: k.talks.map((t) => ({ ...t, msgs: t.msgs.map(settle) })), at: k.at };
  } catch { /* storage off */ }
  return { talks: [], at: "" };
}

const I = ({ d, size = 18, w = 1.6 }: { d: string; size?: number; w?: number }) => <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const D = {
  x: "M5 5l10 10M15 5L5 15",
  side: "M3 5.5A1.5 1.5 0 014.5 4h11A1.5 1.5 0 0117 5.5v9a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 013 14.5zM12 4v12",
  full: "M8 4H4v4M12 16h4v-4M4 4l5 5M16 16l-5-5",
  pen: "M4 16h3l8.5-8.5a1.8 1.8 0 00-3-3L4 13zM11.5 5.5l3 3",
  up: "M10 16V4M4.5 9.5L10 4l5.5 5.5",
  plus: "M10 4v12M4 10h12",
};

function FileChip({ f, onRemove }: { f: NonNullable<Turn["file"]>; onRemove?: () => void }) {
  const tone = f.kind === "pdf" ? "#D7262E" : f.kind === "xlsx" ? "#1d6f42" : "#3b4049";
  return (
    <span className="twc-file">
      <span className="twc-ext" style={{ background: tone }}>{f.kind.toUpperCase()}</span>
      <span><b>{f.name}</b><small>{f.size}</small></span>
      {onRemove && <button type="button" aria-label="Remove file" onClick={onRemove}><I d={D.x} size={14} /></button>}
    </span>
  );
}

function CardView({ c }: { c: Card }) {
  return (
    <div className="twc-card">
      <h3>{c.title}</h3>
      {c.kind === "table" ? (
        <div className="twc-scroll"><table><thead><tr>{c.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{c.rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j} className={x.startsWith("!") ? "warn" : undefined}>{x.replace(/^!/, "")}</td>)}</tr>)}</tbody></table></div>
      ) : c.kind === "stats" ? (
        <div className="twc-stats">{c.items.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
      ) : (
        <ol className={c.kind === "draft" ? "draft" : undefined}>{c.items.map((x) => <li key={x}>{x}</li>)}</ol>
      )}
      {c.foot && <p>{c.foot}</p>}
    </div>
  );
}

export function Chat({ ctx, mode, onMode, onClose }: { ctx: TwinCtx; mode: "full" | "side"; onMode: (m: "full" | "side") => void; onClose: () => void }) {
  const script = chatScript(ctx);
  const who = `${ctx.product}:${ctx.role}:${ctx.who ?? ""}`;
  const [start] = useState(() => keptTalks(who));
  const [talks, setTalks] = useState<Talk[]>(start.talks);
  const [at, setAt] = useState(start.at);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<Turn["file"] | undefined>();
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const msgs = talks.find((t) => t.id === at)?.msgs ?? [];
  // an office sign-in belongs to the post, not to a person: greeted without a name
  const first = /office|account|admin|cashier|principal|cell|school|college/i.test(ctx.who ?? "") || ctx.role === "office" ? "" : (ctx.who ?? "").replace(/^(mr|mrs|ms|dr|prof)\.?\s+/i, "").split(" ")[0];
  const hour = new Date().getHours();
  const hello = `Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, ${first}`;

  useEffect(() => { try { sessionStorage.setItem(KEPT, JSON.stringify({ who, talks: talks.slice(0, 12), at })); } catch { /* storage off */ } }, [talks, at, who]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [talks, at, mode]);
  useEffect(() => () => { run.current++; }, []);
  useEffect(() => { const t = box.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(180, t.scrollHeight)}px`; } }, [draft, mode]);
  useEffect(() => { box.current?.focus(); }, [at, mode]);

  const edit = (id: string, f: (m: Msg[]) => Msg[]) => setTalks((all) => all.map((t) => (t.id === id ? { ...t, msgs: f(t.msgs) } : t)));
  const last = (id: string, f: (m: Twins) => Twins) => edit(id, (m) => { const z = m.at(-1); return z?.from === "twin" ? [...m.slice(0, -1), f(z)] : m; });

  async function answer(id: string, turn: Turn) {
    const tk = ++run.current, fast = reduced(), ok = () => tk === run.current;
    setBusy(true);
    try {
      edit(id, (m) => [...m, { from: "twin", text: turn.reply, notes: [], shown: 0, cardOn: false, typing: true, card: turn.card, links: turn.links }]);
      await sleep(fast ? 100 : 800); if (!ok()) return;
      last(id, (m) => ({ ...m, typing: false }));
      for (const n of turn.notes ?? []) {
        last(id, (m) => ({ ...m, notes: [...m.notes, { text: n, done: false }] }));
        await sleep(fast ? 80 : 650 + n.length * 8); if (!ok()) return;
        last(id, (m) => ({ ...m, notes: m.notes.map((x) => ({ ...x, done: true })) }));
      }
      const words = turn.reply.split(" ").length;
      for (let i = 1; i <= words; i++) {
        if (!ok()) return;
        last(id, (m) => ({ ...m, shown: i }));
        if (!fast) await sleep(26 + Math.random() * 34);
      }
      await sleep(fast ? 50 : 200); if (!ok()) return;
      last(id, (m) => ({ ...m, cardOn: true }));
    } finally { if (tk === run.current) setBusy(false); }
  }

  function halt() { run.current++; setBusy(false); setTalks((all) => all.map((t) => (t.id === at ? { ...t, msgs: t.msgs.map((m) => (m.from === "twin" ? { ...m, typing: false } : m)) } : t))); }

  function ask(text: string, withFile?: Turn["file"], known?: Turn) {
    if (!demoAllowed() || busy || !text) return;
    const turn = known ?? script?.turns.find((t) => t.user.toLowerCase() === text.toLowerCase())
      ?? { user: text, reply: "Twin is in beta, so in this demo it answers prepared questions only. Start a new chat to see them." };
    let id = at;
    if (!msgs.length) { id = `t${Date.now()}`; const t: Talk = { id, title: text, msgs: [] }; setTalks((all) => [t, ...all]); setAt(id); }
    setTalks((all) => all.map((t) => (t.id === id ? { ...t, msgs: [...t.msgs, { from: "me", text, file: withFile }] } : t)));
    setDraft(""); setFile(undefined);
    void answer(id, turn);
  }

  function fresh() { halt(); setAt(""); setDraft(""); setFile(undefined); }
  function openTalk(id: string) { halt(); setAt(id); }

  // what is left to try in this chat; a new chat offers them all
  const asked = new Set(msgs.filter((m) => m.from === "me").map((m) => m.text));
  const next = (script?.turns ?? []).filter((t) => !asked.has(t.user));

  const composer = (
    <form className="twc-comp" onSubmit={(e) => { e.preventDefault(); ask(draft.trim(), file); }}>
      {file && <div className="twc-att"><FileChip f={file} onRemove={() => setFile(undefined)} /></div>}
      <textarea ref={box} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask Twin" aria-label="Message Twin"
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(draft.trim(), file); } }} />
      <div className="twc-row">
        <button type="button" className="twc-ic" aria-label="Attach a file" title="Attach a file" onClick={() => setFile({ name: "Notes.pdf", kind: "pdf", size: "120 KB" })}><I d={D.plus} size={20} /></button>
        {busy
          ? <button type="button" className="twc-send" aria-label="Stop" onClick={halt}><i /></button>
          : <button type="submit" className="twc-send" aria-label="Send" disabled={!draft.trim()}><I d={D.up} size={17} w={2} /></button>}
      </div>
    </form>
  );
  const tries = (items: Turn[]) => items.length > 0 && !busy && (
    <div className="twc-try">{items.map((t) => <button key={t.user} type="button" onClick={() => ask(t.user, t.file, t)}>{t.user}</button>)}</div>
  );

  const talk = (
    <div className="twc-talk">
      {msgs.length === 0 ? (
        <div className="twc-new">
          <Cell size={mode === "full" ? 60 : 52} live />
          <h2>{first ? hello : "How can I help?"}</h2>
          {mode === "full" && composer}
          {tries(next)}
        </div>
      ) : (
        <div className="twc-flow" ref={list} aria-live="polite">
          <div className="twc-in">
            {msgs.map((m, i) => m.from === "me" ? (
              <div key={i} className="twc-me">{m.file && <FileChip f={m.file} />}<div className="twc-bub">{m.text}</div></div>
            ) : (
              <div key={i} className="twc-twin">
                <Cell size={26} live={busy && i === msgs.length - 1} />
                <div className="twc-tb">
                  {m.typing && <span className="twc-dots" aria-label="Twin is thinking"><i /><i /><i /></span>}
                  {m.notes.map((n, j) => <div key={j} className={`twc-note${n.done ? " done" : ""}`}>{n.text}</div>)}
                  {m.shown > 0 && <p>{m.text.split(" ").slice(0, m.shown).join(" ")}</p>}
                  {m.cardOn && m.card && <CardView c={m.card} />}
                  {/* a page opened from the chat keeps the chat beside it */}
                  {m.cardOn && m.links && <div className="twc-links">{m.links.map((l) => <a key={l.href} href={l.href} onClick={() => onMode("side")}>{l.label}</a>)}</div>}
                </div>
              </div>
            ))}
            {tries(next.slice(0, 2))}
          </div>
        </div>
      )}
      {(mode === "side" || msgs.length > 0) && <div className="twc-foot">{composer}</div>}
      <small className="twc-care">Twin is in beta and can make mistakes. Check important details.</small>
    </div>
  );

  if (mode === "side") return (
    <section className="twd-side twc" aria-label="Twin AI" role="complementary">
      <header className="twd-sh">
        <Cell size={20} /><b>Twin AI</b><span className="twd-beta">Beta</span>
        <button type="button" className="twd-ib" aria-label="New chat" title="New chat" onClick={fresh}><I d={D.pen} /></button>
        <button type="button" className="twd-ib" aria-label="Full screen" title="Full screen" onClick={() => onMode("full")}><I d={D.full} /></button>
        <button type="button" className="twd-ib" aria-label="Close Twin AI" title="Close" onClick={() => { halt(); onClose(); }}><I d={D.x} /></button>
      </header>
      <div className="twd-sheet">{talk}</div>
    </section>
  );
  return (
    <section className="twc twc-full" aria-label="Twin AI">
      <aside>
        <button type="button" className="twc-fresh" onClick={fresh}><I d={D.pen} />New chat</button>
        {talks.length > 0 && <h3>Chats</h3>}
        <nav aria-label="Chats">
          {talks.map((t) => <button key={t.id} type="button" aria-current={t.id === at || undefined} title={t.title} onClick={() => openTalk(t.id)}>{t.title}</button>)}
        </nav>
      </aside>
      <div className="twc-page">
        <header>
          <b>Twin AI</b><span className="twd-beta">Beta</span>
          <button type="button" className="twd-ib" title="Keep it beside the page" onClick={() => onMode("side")}><I d={D.side} /><span>Side panel</span></button>
          <button type="button" className="twd-ib" aria-label="Close Twin AI" title="Close (Esc)" onClick={() => { halt(); onClose(); }}><I d={D.x} /></button>
        </header>
        {talk}
      </div>
    </section>
  );
}
