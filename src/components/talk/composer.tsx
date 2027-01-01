"use client";
// The composer (design Kit: Composer, Embeds "auto-embed while writing", Attachments, Photos, files and voice).
// Links typed or pasted become previews under the text at once (at most 3; the x keeps the plain link). Attachments go
// through the storage adapter (src/lib/talk-storage.ts): while the institution has no storage, Photos, Files and voice
// show "Not available yet"; Google Drive and OneDrive links always work. No camera anywhere (gallery and files only).
import { useEffect, useMemo, useRef, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, mmss, useToast } from "@/components/talk/ui";
import { EmbedCard, URL_RE, classify } from "@/components/talk/embeds";
import { LIMITS, MAX_FILE, compressPhoto, startRecording, storageFor, type Recorder } from "@/lib/talk-storage";
import { mediaStatus, mentionFind, viewThread, type Att, type Embed, type Group, type Person } from "@/lib/talk-live";
import { toTokens, type Picked } from "@/components/talk/mention-box";
import { useTalk } from "@/components/talk/app";

let media: Promise<string | null> | null = null;
const storageSetting = () => (media ??= mediaStatus().then((r) => (r.ok ? r.data.storage : null)));
const unfurled = new Map<string, Promise<Partial<Embed>>>();
function unfurl(e: Embed): Promise<Partial<Embed>> {
  if (e.kind !== "video" && e.kind !== "site" && e.kind !== "topic") return Promise.resolve({});
  if (!unfurled.has(e.url)) {
    unfurled.set(e.url, e.kind === "topic"
      ? viewThread(Number(new URL(e.url).pathname.split("/")[2])).then((r) => (r.ok ? { title: r.data.title, sub: `${r.data.category} · ${r.data.replies.length} replies` } : {}))
      : fetch(`/api/talk/unfurl?u=${encodeURIComponent(e.url)}`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  }
  return unfurled.get(e.url)!;
}

type Photo = { id: number; name: string; url: string; before: number; after: number | null; blob: Blob | null; type: string };
type FileAtt = { id: number; name: string; bytes: number; mime: string; file: File; progress: number | null };
type Voice = { blob: Blob; seconds: number; waveform: number[] };
const kb = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
let seq = 1;

export type SendResult = { ok: true } | { ok: false; error: string };
export function Composer({ room = null, placeholder = "Write a reply. Type @ to mention someone, # for a tag.", send, sendLabel = "Reply", minHeight, compact = false, autoFocus = false, onCancel, initial = "",
  hideSend = false, actionRef, onText, style }: {
  room?: number | null; placeholder?: string; send: (body: string, embeds: Embed[], atts: Att[]) => Promise<SendResult>; sendLabel?: string; minHeight?: number; compact?: boolean;
  autoFocus?: boolean; onCancel?: () => void; initial?: string; hideSend?: boolean; actionRef?: React.MutableRefObject<(() => Promise<void>) | null>; onText?: (s: string) => void;
  style?: React.CSSProperties;
}) {
  const { home } = useTalk();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  const [picked] = useState<Picked>(() => new Map());
  const [skip, setSkip] = useState<string[]>([]);
  const [meta, setMeta] = useState<Record<string, Partial<Embed>>>({});
  const [sug, setSug] = useState<{ kind: "@" | "#"; q: string; people: Person[]; groups: Group[]; tags: { name: string; n: number }[]; hl: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const [store, setStore] = useState<string | null>(null);
  const [links, setLinks] = useState<Att[]>([]);
  const [linkBox, setLinkBox] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [files, setFiles] = useState<FileAtt[]>([]);
  const [voice, setVoice] = useState<Voice | null>(null);
  const [rec, setRec] = useState<{ r: Recorder; t: number; levels: number[] } | null>(null);
  const [micAsk, setMicAsk] = useState(false);
  const [limit, setLimit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const photoIn = useRef<HTMLInputElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  useEffect(() => { storageSetting().then(setStore); }, []);
  useEffect(() => { if (autoFocus) ta.current?.focus(); }, [autoFocus]);
  const adapter = storageFor(store);

  // previews: the first 3 links that were not dismissed
  const embeds = useMemo(() => {
    const seen = new Set<string>(), out: Embed[] = [];
    for (const m of text.match(URL_RE) ?? []) {
      const e = classify(m);
      if (seen.has(e.url) || skip.includes(e.url)) continue;
      seen.add(e.url); out.push({ ...e, ...meta[e.url] });
      if (out.length === 3) break;
    }
    return out;
  }, [text, skip, meta]);
  useEffect(() => {
    for (const e of embeds) if (!(e.url in meta)) unfurl(e).then((m) => setMeta((old) => ({ ...old, [e.url]: m })));
  }, [embeds, meta]);

  // @ and # suggestions for the word at the caret
  const onType = (v: string) => {
    setText(v); setErr(null); onText?.(v);
    const caret = ta.current?.selectionStart ?? v.length;
    const m = v.slice(0, caret).match(/(^|\s)([@#])([\w.-]*)$/);
    if (!m) { setSug(null); return; }
    const kind = m[2] as "@" | "#", q = m[3];
    if (kind === "#") {
      const tags = home.tags.filter((t) => t.name.includes(q.toLowerCase())).slice(0, 6);
      setSug(tags.length ? { kind, q, people: [], groups: [], tags, hl: 0 } : null);
      return;
    }
    mentionFind(q, room).then((r) => {
      if (!r.ok) return;
      const people = r.data.people.slice(0, 6), groups = r.data.groups.slice(0, 4);
      setSug(people.length || groups.length ? { kind, q, people, groups, tags: [], hl: 0 } : null);
    });
  };
  const pick = (label: string, key: string | null) => {
    const el = ta.current!;
    const caret = el.selectionStart;
    const before = text.slice(0, caret).replace(/([@#])([\w.-]*)$/, ""), after = text.slice(caret);
    const word = sug!.kind === "#" ? `#${label} ` : `@${label.replace(/^@/, "")} `;
    if (key) picked.set(label.replace(/^@/, ""), key);
    const v = before + word + after;
    setText(v); setSug(null);
    requestAnimationFrame(() => { el.focus(); const p = (before + word).length; el.setSelectionRange(p, p); });
  };
  const options = sug ? [
    ...sug.groups.map((g) => ({ label: g.label, key: `g:${g.token}`, small: g.detail, icon: "at" as const })),
    ...sug.people.map((p) => ({ label: p.name, key: p.key, small: p.role, icon: null })),
    ...sug.tags.map((t) => ({ label: t.name, key: null, small: `${t.n} topics`, icon: "hash" as const })),
  ] : [];
  const onKey = (e: React.KeyboardEvent) => {
    if (sug && options.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setSug({ ...sug, hl: (sug.hl + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length }); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); const o = options[sug.hl]; pick(o.label, o.key); return; }
      if (e.key === "Escape") { setSug(null); return; }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
  };
  const wrap = (a: string, b = a) => {
    const el = ta.current!; const s = el.selectionStart, en = el.selectionEnd;
    const v = text.slice(0, s) + a + text.slice(s, en) + b + text.slice(en);
    setText(v); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + a.length, en + a.length); });
  };
  const prefix = (p: string) => {
    const el = ta.current!; const s = el.selectionStart; const ls = text.lastIndexOf("\n", s - 1) + 1;
    setText(text.slice(0, ls) + p + text.slice(ls)); requestAnimationFrame(() => el.focus());
  };

  // attachments
  const fileCount = files.length + links.length;
  const addPhotos = async (list: FileList | null) => {
    if (!list) return;
    const room = LIMITS.photos - photos.length;
    const take = [...list].filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (list.length > room) setLimit("Up to 10 photos and 5 files per post.");
    for (const f of take) {
      const p: Photo = { id: seq++, name: f.name, url: URL.createObjectURL(f), before: f.size, after: null, blob: null, type: f.type };
      setPhotos((old) => [...old, p]);
      compressPhoto(f).then((c) => setPhotos((old) => old.map((x) => (x.id === p.id ? { ...x, after: c.blob.size, blob: c.blob, type: c.type } : x))))
        .catch(() => setPhotos((old) => old.map((x) => (x.id === p.id ? { ...x, after: f.size, blob: f } : x))));
    }
  };
  const addFiles = (list: FileList | null) => {
    if (!list) return;
    for (const f of [...list]) {
      if (f.size > MAX_FILE) { setLimit(`${f.name} is too big (max 20 MB).`); continue; }
      if (files.length + links.length >= LIMITS.files) { setLimit("Up to 10 photos and 5 files per post."); break; }
      setFiles((old) => [...old, { id: seq++, name: f.name, bytes: f.size, mime: f.type || "application/octet-stream", file: f, progress: null }]);
    }
  };
  const addLink = (raw: string) => {
    const url = raw.trim();
    const ok = /^https:\/\/(drive\.google\.com|docs\.google\.com|onedrive\.live\.com|1drv\.ms|[a-z0-9-]+\.sharepoint\.com|[a-z0-9-]+-my\.sharepoint\.com)\//.test(url);
    if (!ok) { toast("Paste a Google Drive or OneDrive link.", { type: "warn" }); return false; }
    if (fileCount >= LIMITS.files) { setLimit("Up to 10 photos and 5 files per post."); return false; }
    const c = classify(url);
    setLinks((old) => [...old, { kind: /google/.test(url) ? "drive" : "onedrive", name: c.title && c.title !== "Google Doc" ? c.title : /google/.test(url) ? "Google Drive file" : "OneDrive file", url }]);
    return true;
  };

  // voice
  const micStart = async () => {
    if (!adapter.name) return;
    if (!micAsk && !localStorage.getItem("talk.mic")) { setMicAsk(true); return; }
    try {
      const r = await startRecording();
      localStorage.setItem("talk.mic", "1");
      setMicAsk(false); setVoice(null);
      setRec({ r, t: 0, levels: [] });
    } catch { toast("Couldn't use your microphone. Please allow it and try again.", { type: "err" }); setMicAsk(false); }
  };
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRec((x) => (x ? { ...x, t: x.t + 0.25, levels: [...x.levels.slice(-59), x.r.level()] } : x)), 250);
    return () => clearInterval(t);
  }, [rec?.r]); // eslint-disable-line react-hooks/exhaustive-deps
  const micStop = async () => { if (!rec) return; const v = await rec.r.stop(); setRec(null); setVoice(v); };

  const submit = async () => {
    if (busy) return;
    const body = toTokens(text.trim(), picked);
    if (!body && !voice) { ta.current?.focus(); return; }
    setBusy(true); setErr(null);
    try {
      const atts: Att[] = [...links];
      for (const p of photos) {
        const up = await adapter.upload(p.blob ?? new Blob(), { kind: "photo", name: p.name, mime: p.type, bytes: p.after ?? p.before });
        atts.push({ kind: "photo", name: p.name, object_key: up.object_key, mime: p.type, bytes: p.after, orig_bytes: p.before });
      }
      for (const f of files) {
        const up = await adapter.upload(f.file, { kind: "file", name: f.name, mime: f.mime, bytes: f.bytes }, (x) => setFiles((old) => old.map((y) => (y.id === f.id ? { ...y, progress: x } : y))));
        atts.push({ kind: "file", name: f.name, object_key: up.object_key, mime: f.mime, bytes: f.bytes });
      }
      if (voice) {
        const up = await adapter.upload(voice.blob, { kind: "voice", name: "Voice message", mime: voice.blob.type, bytes: voice.blob.size });
        atts.push({ kind: "voice", name: "Voice message", object_key: up.object_key, mime: voice.blob.type, bytes: voice.blob.size, duration: voice.seconds, waveform: voice.waveform });
      }
      const r = await send(body || "Voice message", embeds.map(({ url, kind, title, sub, site, dur, pages }) => ({ url, kind, title, sub, site, dur, pages })), atts);
      if (!r.ok) { setErr(r.error); return; }
      setText(""); setSkip([]); setLinks([]); setPhotos([]); setFiles([]); setVoice(null); setLimit(null); picked.clear();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Your text is kept.");
    } finally { setBusy(false); }
  };

  useEffect(() => { if (actionRef) actionRef.current = submit; });
  const off = !adapter.name;
  return (
    <div className="composer" ref={box} style={{ position: "relative", ...(compact ? { margin: 0 } : {}), ...style }}
      onDragOver={(e) => { if (!off) e.preventDefault(); }} onDrop={(e) => { if (off) return; e.preventDefault(); addFiles(e.dataTransfer.files); }}>
      <textarea ref={ta} value={text} placeholder={placeholder} aria-label={placeholder} disabled={busy} style={minHeight ? { minHeight } : undefined}
        onChange={(e) => onType(e.target.value)} onKeyDown={onKey} onBlur={() => setTimeout(() => setSug(null), 150)} />
      {sug && options.length > 0 && (
        <div className="pop" style={{ left: 16, top: 56 }}>
          <div className="ph">{sug.kind === "#" ? "Tags" : sug.groups.length && !sug.people.length ? "Groups" : "People"}</div>
          {options.map((o, i) => (
            <button key={o.label + i} className={`opt${i === sug.hl ? " hl" : ""}`} onMouseDown={(e) => { e.preventDefault(); pick(o.label, o.key); }}>
              {o.icon ? <Ic k={o.icon} s={16} /> : <Av n={o.label} s={24} />}{o.label}<small>{o.small}</small>
            </button>
          ))}
        </div>
      )}
      {embeds.length > 0 && (
        <div className="cprev" style={{ padding: "0 12px" }}>
          {embeds.map((e) => <EmbedCard key={e.url} e={e} onRemove={() => setSkip((s) => [...s, e.url])} />)}
        </div>
      )}
      {photos.length > 0 && (
        <div className="pstrip" aria-label="Photos">
          {photos.map((p) => (
            <span className="pcell" key={p.id}>
              <span className="pthumb">
                <img src={p.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                {p.after == null && <span className="cmp2">Compressing</span>}
                <button aria-label="Remove photo" onClick={() => { URL.revokeObjectURL(p.url); setPhotos((old) => old.filter((x) => x.id !== p.id)); }}><Ic k="close" s={12} /></button>
              </span>
              <small title="Reduced before upload">{kb(p.before)}{p.after != null && ` → ${kb(p.after)}`}</small>
            </span>
          ))}
        </div>
      )}
      {(files.length > 0 || links.length > 0) && (
        <div className="atts">
          {files.map((f) => (
            <span className="achip" key={f.id}>
              <Ic k={/pdf/.test(f.mime) ? "pdf" : "file"} s={16} /><span className="n">{f.name}</span><span className="z">{kb(f.bytes)}</span>
              {f.progress != null && f.progress < 1 && <span className="prog" style={{ width: `${Math.round(f.progress * 100)}%` }} />}
              <button aria-label={`Remove ${f.name}`} onClick={() => setFiles((old) => old.filter((x) => x.id !== f.id))}><Ic k="close" s={14} /></button>
            </span>
          ))}
          {links.map((a, i) => (
            <span className="achip" key={a.url}>
              <Ic k="cloud" s={16} /><span className="n">{a.name}</span><span className="z">{a.kind === "drive" ? "Google Drive" : "OneDrive"}</span>
              <button aria-label={`Remove ${a.name}`} onClick={() => setLinks((old) => old.filter((_, j) => j !== i))}><Ic k="close" s={14} /></button>
            </span>
          ))}
        </div>
      )}
      {linkBox !== null && (
        <div className="atts" style={{ alignItems: "center" }}>
          <input className="field" style={{ flex: 1, minWidth: 220 }} autoFocus placeholder="Paste a Google Drive or OneDrive link" value={linkBox} onChange={(e) => setLinkBox(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (addLink(linkBox)) setLinkBox(null); } if (e.key === "Escape") setLinkBox(null); }} />
          <button className="btn sm" onClick={() => { if (addLink(linkBox)) setLinkBox(null); }}>Attach</button>
          <button className="btn ghost sm" onClick={() => setLinkBox(null)}>Cancel</button>
        </div>
      )}
      {micAsk && (
        <div className="micask"><Ic k="mic" s={18} /><span style={{ flex: 1, minWidth: 180 }}>TALK needs your microphone to record. Your browser will ask once.</span>
          <button className="btn sm" onClick={() => setMicAsk(false)}>Not now</button><button className="btn pri sm" onClick={() => { localStorage.setItem("talk.mic", "1"); micStart(); }}>Allow</button></div>
      )}
      {rec && (
        <div className="vrec" role="status">
          <span className="rdot" aria-hidden="true" /><span className="tm">{mmss(rec.t)}</span>
          <span className="wave" aria-label="Recording">{rec.levels.map((l, i) => <i key={i} style={{ height: 6 + Math.round(22 * l) }} />)}</span>
          <button className="btn ghost sm" onClick={() => { rec.r.cancel(); setRec(null); }}>Cancel</button>
          <button className="btn sm" onClick={micStop}><Ic k="stop" s={14} />Stop</button>
        </div>
      )}
      {voice && !rec && (
        <div className="vrec">
          <button className="ib" aria-label="Play" onClick={() => new Audio(URL.createObjectURL(voice.blob)).play()}><Ic k="play" s={18} /></button>
          <span className="wave">{voice.waveform.map((v, i) => <i key={i} style={{ height: 6 + Math.round(22 * v / 100) }} />)}</span>
          <span className="tm" style={{ minWidth: "auto" }}>{mmss(voice.seconds)}</span>
          <button className="btn ghost sm" onClick={micStart}>Re-record</button>
          <button className="btn danger sm" onClick={() => setVoice(null)}><Ic k="trash" s={14} />Delete</button>
        </div>
      )}
      {limit && <div className="alim lim" role="status"><Ic k="warn" s={14} />{limit}</div>}
      <div className="ctools">
        <button className="ib" aria-label="Bold" onClick={() => wrap("**")}><Ic k="bold" s={18} /></button>
        {!compact && <button className="ib" aria-label="Italic" onClick={() => wrap("_")}><Ic k="italic" s={18} /></button>}
        <button className="ib" aria-label="Code" onClick={() => wrap("`")}><Ic k="code" s={18} /></button>
        {!compact && <>
          <button className="ib" aria-label="Link" onClick={() => wrap("", " https://")}><Ic k="link" s={18} /></button>
          <button className="ib" aria-label="List" onClick={() => prefix("- ")}><Ic k="list" s={18} /></button>
          <button className="ib" aria-label="Quote" onClick={() => prefix("> ")}><Ic k="quote" s={18} /></button>
          <span className="sep" />
        </>}
        <span style={{ position: "relative", display: "inline-grid" }}>
          <button className="ib" aria-label="Attach" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ic k="clip" s={18} /></button>
          {menu && (
            <div className="pop menu amenu" role="menu" style={{ top: 40, left: 0, width: 260 }} onMouseLeave={() => setMenu(false)}>
              {off ? (
                <>
                  <span className="opt off" aria-disabled="true"><Ic k="image" s={18} />Photos<small>Not available yet</small></span>
                  <span className="opt off" aria-disabled="true"><Ic k="file" s={18} />Files<small>Not available yet</small></span>
                </>
              ) : (
                <>
                  <button className="opt" onClick={() => { setMenu(false); photoIn.current?.click(); }}><Ic k="image" s={18} />Photos<small>up to 10</small></button>
                  <button className="opt" onClick={() => { setMenu(false); fileIn.current?.click(); }}><Ic k="file" s={18} />Files<small>up to 5</small></button>
                </>
              )}
              <hr />
              <button className="opt" onClick={() => { setMenu(false); setLinkBox(""); }}><Ic k="link" s={18} />A Drive or OneDrive link</button>
              <span className="opt off" aria-disabled="true"><Ic k="cloud" s={18} />Ask your office to connect Drive</span>
            </div>
          )}
        </span>
        <button className={`ib micb${rec ? " rec" : ""}`} aria-label={rec ? "Stop recording" : off ? "Voice messages are coming soon" : "Record a voice message"}
          title={off ? "Not available yet" : undefined} disabled={off} style={off ? { opacity: 0.42 } : undefined} onClick={rec ? micStop : micStart}>
          {rec ? <Ic k="stop" s={16} /> : <Ic k="mic" s={18} />}
        </button>
        {!compact && <button className="ib" aria-label="Mention" onClick={() => { wrap("@", ""); onType(text + "@"); }}><Ic k="at" s={18} /></button>}
        <input ref={photoIn} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
        <input ref={fileIn} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.odt,.ods,.odp" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        {onCancel && <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={onCancel}>Cancel</button>}
        {!hideSend && (
          <button className="btn pri sm" style={onCancel ? { marginLeft: 8 } : undefined} disabled={busy || (!text.trim() && !voice)} onClick={submit}>
            {busy ? <><span className="spin" />Sending</> : <><Ic k="send" s={16} />{sendLabel}</>}
          </button>
        )}
      </div>
      {err && (
        <div className="cerr"><Ic k="alert" s={16} /><b style={{ color: "var(--ink)", fontWeight: 600 }}>Not sent.</b> {err === "Your text is kept." ? err : `${err} Your text is kept.`}
          <button className="btn sm" style={{ marginLeft: "auto" }} onClick={submit}>Try again</button></div>
      )}
    </div>
  );
}
