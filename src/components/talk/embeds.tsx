"use client";
// Link previews ("embeds"), attachment cards, the voice card and post text: design Kit sections Embeds, Attachments,
// Photos, files and voice. Allow-list: YouTube, Google Docs/Sheets/Slides/Drive, Microsoft Office/OneDrive, PDF, images,
// GitHub and gists, CampusTwin and TALK; any other site gets the plain preview. Nothing loads until it is clicked.
import { useState } from "react";
import { Ic, type IconName } from "@/components/talk/icons";
import { mmss } from "@/components/talk/ui";
import type { Att, Embed } from "@/lib/talk-live";

/* ---------- what a link is (no network) ---------- */
export function classify(raw: string): Embed {
  const url = raw.replace(/[).,;!?]+$/, "");
  let u: URL;
  try { u = new URL(url); } catch { return { url, kind: "site" }; }
  const h = u.hostname.replace(/^www\./, ""), p = u.pathname;
  if (h === "youtu.be" || h.endsWith("youtube.com")) return { url, kind: "video", site: "YouTube" };
  if (h === "docs.google.com") {
    if (p.startsWith("/spreadsheets")) return { url, kind: "sheet", site: "Google Sheets", title: "Google Sheet" };
    if (p.startsWith("/presentation")) return { url, kind: "slides", site: "Google Slides", title: "Google Slides" };
    return { url, kind: "doc", site: "Google Docs", title: "Google Doc" };
  }
  if (h === "drive.google.com") return { url, kind: "doc", site: "Google Drive", title: "Google Drive file" };
  if (h === "1drv.ms" || h === "onedrive.live.com" || h.endsWith(".sharepoint.com") || h.endsWith("office.com"))
    return { url, kind: "office", site: "Microsoft Office", title: decodeURIComponent(p.split("/").pop() || "") || "Office file" };
  if (/\.pdf$/i.test(p)) return { url, kind: "pdf", site: "PDF", title: decodeURIComponent(p.split("/").pop() || "file.pdf") };
  if (/\.(png|jpe?g|webp|gif)$/i.test(p)) return { url, kind: "image", site: h, title: decodeURIComponent(p.split("/").pop() || "") };
  if (h === "github.com" || h === "gist.github.com") {
    const parts = p.split("/").filter(Boolean);
    return { url, kind: "code", site: "GitHub", title: parts[parts.length - 1] || parts.join("/"), sub: parts.slice(0, 2).join("/") };
  }
  if (/\.campustwin\.org$/.test(h) && /^\/t\/\d+/.test(p)) return { url, kind: "topic", site: "TALK" };
  return { url, kind: "site", site: h };
}
export const URL_RE = /https:\/\/[^\s<>"')\]]+/g;

/* ---------- cards ---------- */
const Ex = ({ onRemove }: { onRemove?: () => void }) =>
  onRemove ? <button className="ex" aria-label="Remove the preview, keep the link" title="Remove the preview" onClick={(e) => { e.preventDefault(); onRemove(); }}><Ic k="close" s={14} /></button> : null;
const seedOf = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 97;
function Thumb({ seed }: { seed: number }) {
  return (
    <svg className="th" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="160" height="90" fill="#1c1c1c" />
      <circle cx={40 + (seed * 13) % 80} cy={30 + (seed * 7) % 30} r="28" fill="#2b3440" />
      <rect x={70 - (seed * 5) % 30} y="40" width="90" height="60" fill="#3b2f2a" transform="rotate(-8 100 70)" />
      <rect x="0" y="70" width="160" height="20" fill="#222" />
    </svg>
  );
}
const ytId = (url: string) => { try { const u = new URL(url); return u.hostname === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v") ?? u.pathname.split("/").pop(); } catch { return null; } };
export function EmbedCard({ e, onRemove }: { e: Embed; onRemove?: () => void }) {
  const [play, setPlay] = useState(false);
  const fileIcon: Record<string, IconName> = { doc: "doc", sheet: "sheet", slides: "slides", office: "doc" };
  switch (e.kind) {
    case "video": {
      const id = ytId(e.url);
      return (
        <div className="emb" data-url={e.url}>
          <Ex onRemove={onRemove} />
          {play && id ? (
            <div className="vid"><iframe src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1`} title={e.title ?? "Video"} allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} /></div>
          ) : (
            <button className="vid" aria-label={`Play ${e.title ?? "video"}`} onClick={() => setPlay(true)}>
              <Thumb seed={seedOf(e.url)} /><span className="pl"><Ic k="play" s={24} /></span>{e.dur && <span className="du">{e.dur}</span>}
            </button>
          )}
          <div className="eb" style={{ paddingTop: 12 }}><div className="et">{e.title || "YouTube video"}</div><div className="es">{[e.sub, "YouTube"].filter(Boolean).join(" · ")}</div></div>
        </div>
      );
    }
    case "doc": case "sheet": case "slides": case "office":
      return (
        <div className="emb" data-url={e.url}>
          <Ex onRemove={onRemove} />
          <a className="efile" href={e.url} target="_blank" rel="noopener noreferrer">
            <span className="fi"><Ic k={fileIcon[e.kind]} s={22} /></span>
            <span style={{ minWidth: 0 }}><span className="nm" style={{ display: "block" }}>{e.title || e.site}</span><span className="es" style={{ display: "block" }}>{[e.sub, `Opens in ${e.site}`].filter(Boolean).join(" · ")}</span></span>
            <span className="sec"><Ic k="open" s={18} /></span>
          </a>
        </div>
      );
    case "pdf":
      return (
        <div className="emb" data-url={e.url}>
          <Ex onRemove={onRemove} />
          <div className="epdf">
            <span className="pg"><i className="h" />{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</span>
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }} className="ter"><Ic k="pdf" s={16} />PDF{e.pages ? ` · ${e.pages} pages` : ""}</span>
              <span className="et" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{e.title}</span>
              <span className="es">{e.site && e.site !== "PDF" ? e.site : "Opens in a new tab"}</span>
              <span style={{ marginTop: "auto", display: "flex", gap: 4 }}>
                <a className="btn sm" href={e.url} target="_blank" rel="noopener noreferrer"><Ic k="open" s={16} />Open</a>
                <a className="ib sm" aria-label="Download" href={e.url} download><Ic k="download" s={18} /></a>
              </span>
            </div>
          </div>
        </div>
      );
    case "image": return <LinkedImage e={e} onRemove={onRemove} />;
    case "code":
      return (
        <div className="emb ecode" data-url={e.url}>
          <Ex onRemove={onRemove} />
          <div className="ef"><Ic k="code" s={16} /><b style={{ fontWeight: 600 }}>{e.title}</b><span className="ter">{e.sub}</span></div>
          <div className="ef" style={{ borderTop: "1px solid var(--line)" }}><a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--ink)", fontWeight: 500 }}>View the code</a><span className="ter" style={{ marginLeft: "auto" }}>GitHub</span></div>
        </div>
      );
    case "topic":
      return (
        <div className="emb" data-url={e.url}>
          <Ex onRemove={onRemove} />
          <div className="eh"><Ic k="chat" s={14} />TALK topic</div>
          <a className="etopic" href={new URL(e.url).pathname}>
            <span style={{ minWidth: 0 }}><span className="tt">{e.title || "A TALK topic"}</span><span className="es" style={{ display: "flex", gap: 8, alignItems: "center" }}>{e.sub}</span></span>
            <span className="sec"><Ic k="right" s={18} /></span>
          </a>
        </div>
      );
    default:
      return (
        <div className="emb lp" style={{ margin: "12px 0", boxShadow: "inset 0 0 0 1px var(--line)" }} data-url={e.url}>
          <Ex onRemove={onRemove} />
          <a href={e.url} target="_blank" rel="noopener noreferrer nofollow"><div className="dom">{e.site}</div><div className="h">{e.title || e.site}</div>{e.sub && <div className="d">{e.sub}</div>}</a>
          <div className="thumb" />
        </div>
      );
  }
}
function LinkedImage({ e, onRemove }: { e: Embed; onRemove?: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="eimgs n1" data-url={e.url}>
      {onRemove && <button className="ex" style={{ position: "relative", justifySelf: "end", gridColumn: "1/-1", marginBottom: -4 }} aria-label="Remove the preview, keep the link" onClick={onRemove}><Ic k="close" s={14} /></button>}
      <button aria-label={`Show image ${e.title ?? ""}`} onClick={() => setShow(true)}>
        {show ? <img src={e.url} alt={e.title ?? ""} style={{ display: "block", width: "100%", height: "auto" }} referrerPolicy="no-referrer" />
          : <svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="160" height="120" fill="#222a2e" /><path d="M0 90 L50 55 L90 80 L120 50 L160 85V120H0z" fill="#33424a" /><circle cx="118" cy="30" r="10" fill="#5a5a5a" /></svg>}
      </button>
    </div>
  );
}

/* ---------- attachments in a post ---------- */
const kindIcon = (a: Att): IconName => a.kind === "voice" ? "mic" : /pdf/.test(a.mime ?? a.name) ? "pdf" : /sheet|xls|csv/i.test(a.mime ?? a.name) ? "sheet" : /presentation|ppt/i.test(a.mime ?? a.name) ? "slides" : a.kind === "photo" ? "image" : "doc";
const size = (b?: number | null) => (b == null ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export function AttCard({ a, onRemove }: { a: Att; onRemove?: () => void }) {
  if (a.removed) return <div className="emb"><div className="efile noacc"><span className="fi"><Ic k="lock" s={20} /></span><span style={{ minWidth: 0 }}><span className="nm" style={{ display: "block" }}>{a.name}</span><span className="es" style={{ display: "block" }}>Removed by a moderator.</span></span><span /></div></div>;
  const from = a.kind === "drive" ? "from Google Drive" : a.kind === "onedrive" ? "from OneDrive" : size(a.bytes);
  return (
    <div className="emb">
      <div className="efile">
        <span className="fi"><Ic k={kindIcon(a)} s={22} /></span>
        <span style={{ minWidth: 0 }}><span className="nm" style={{ display: "block" }}>{a.name}</span><span className="es" style={{ display: "block" }}>{from}</span></span>
        <span className="acts2">
          {a.url && <a className="btn sm" href={a.url} target="_blank" rel="noopener noreferrer"><Ic k="open" s={16} />Open</a>}
          {onRemove && <button className="ib sm" aria-label={`Remove ${a.name}`} onClick={onRemove}><Ic k="trash" s={18} /></button>}
        </span>
      </div>
    </div>
  );
}
/** a voice message: play or pause, the waveform with progress, the time left, the speed */
export function VoiceCard({ seconds, waveform, src }: { seconds: number; waveform: number[]; src?: string | null }) {
  const [speed, setSpeed] = useState(1);
  const bars = waveform.length ? waveform : Array.from({ length: 40 }, (_, i) => 20 + Math.round(60 * Math.abs(Math.sin(i * 0.7))));
  return (
    <div className="emb" style={{ maxWidth: 480 }}>
      <div className="vcard">
        <button className="pp" aria-label="Play voice message" disabled={!src}><Ic k="play" s={18} /></button>
        <span className="ter" style={{ display: "inline-grid" }} aria-hidden="true"><Ic k="mic" s={16} /></span>
        <span className="wave">{bars.map((v, i) => <i key={i} style={{ height: 6 + Math.round(22 * v / 100) }} />)}</span>
        <span className="du">{mmss(seconds)}</span>
        <button className="sp" aria-label="Speed" onClick={() => setSpeed(speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1)}>{speed}×</button>
      </div>
    </div>
  );
}

/* ---------- post text: paragraphs, ```code```, > quotes, - lists, **bold**, _italic_, `code`, @mentions, @groups, #tags, links ---------- */
const INLINE = /(@\[(?:sf|st):\d{1,12}\]|@\[g:(?:room|all|staff|campus):\d{1,12}\]|`[^`\n]+`|\*\*[^*\n]+\*\*|(?<!\w)_[^_\n]+_(?!\w)|https:\/\/[^\s<>"')\]]+|(?<![\w&])#[a-z0-9][a-z0-9-]{0,39})/gi;
type Names = { people: Record<string, string>; groups: Record<string, string> };
function inline(p: string, n: Names) {
  return p.split(INLINE).map((s, i) => {
    if (i % 2 === 0) return s.split("\n").map((line, li, arr) => <span key={`${i}-${li}`}>{line}{li < arr.length - 1 && <br />}</span>);
    let m = s.match(/^@\[(sf|st):(\d+)\]$/);
    if (m) return <span key={i} className="mention">@{n.people[`${m[1]}:${m[2]}`] ?? "someone"}</span>;
    m = s.match(/^@\[g:(room|all|staff|campus):(\d+)\]$/);
    if (m) return <span key={i} className="mention">{n.groups[`${m[1]}:${m[2]}`] ?? "@group"}</span>;
    if (s.startsWith("`")) return <code key={i} className="inl">{s.slice(1, -1)}</code>;
    if (s.startsWith("**")) return <b key={i}>{s.slice(2, -2)}</b>;
    if (s.startsWith("_")) return <em key={i}>{s.slice(1, -1)}</em>;
    if (s.startsWith("#")) return <span key={i} className="htag">{s}</span>;
    return <a key={i} href={s} target="_blank" rel="noopener noreferrer nofollow" style={{ color: "#3ea6ff" }}>{s}</a>;
  });
}
export function PostText({ text, people = {}, groups = {}, className = "txt" }: { text: string; people?: Record<string, string>; groups?: Record<string, string>; className?: string }) {
  const n = { people, groups };
  return (
    <div className={className}>
      {text.split(/```/).map((b, bi) => bi % 2 ? (
        <pre className="code" key={bi}>{b.replace(/^[a-z]*\n/, "")}</pre>
      ) : b.split(/\n{2,}/).filter((p) => p.trim()).map((p, pi) => {
        const lines = p.split("\n");
        const k = `${bi}-${pi}`;
        if (lines.every((l) => l.startsWith(">"))) return <div className="quote" key={k}>{inline(lines.map((l) => l.replace(/^>\s?/, "")).join("\n"), n)}</div>;
        if (lines.every((l) => /^[-*] /.test(l))) return <ul key={k} style={{ margin: "0 0 12px", paddingLeft: 20 }}>{lines.map((l, li) => <li key={li}>{inline(l.slice(2), n)}</li>)}</ul>;
        return <p key={k}>{inline(p, n)}</p>;
      }))}
    </div>
  );
}
