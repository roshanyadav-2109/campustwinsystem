"use client";
import { useEffect, useRef, useState } from "react";

// In-app preview of Word, Excel and PowerPoint homework files. The file is read
// from this site only (/api/files/preview/<id>, behind the same permission check
// as opening it) and drawn here in the browser: it is never sent to an outside
// viewer and never gets a public link. The readers load only when a preview opens.

type Kind = "word" | "excel" | "powerpoint";
const MAX = 15 * 1024 * 1024;
const ROWS = 500;
const COLS = 50;

type Sheet = { name: string; rows: string[][]; moreRows: boolean; moreCols: boolean };
type Slide = { n: number; lines: { text: string; level: number; title: boolean }[]; images: string[] };
type State =
  | { s: "loading" }
  | { s: "error"; msg: string }
  | { s: "word" }
  | { s: "excel"; sheets: Sheet[] }
  | { s: "powerpoint"; slides: Slide[] };

const extOf = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
const DOWNLOAD = "This file can't be previewed here. Download it to open it.";

export function OfficePreview({ id, kind, name }: { id: number; kind: Kind; name: string }) {
  const [st, setSt] = useState<State>({ s: "loading" });
  const [tab, setTab] = useState(0);
  const docRef = useRef<HTMLDivElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    let dead = false;
    const ext = extOf(name);
    const supported = kind === "word" ? ext === "docx" : kind === "excel" ? ["xlsx", "xlsm", "csv"].includes(ext) : ext === "pptx";
    (async () => {
      if (!supported) return setSt({ s: "error", msg: DOWNLOAD });
      const res = await fetch(`/api/files/preview/${id}`, { cache: "no-store" }).catch(() => null);
      if (!res) return setSt({ s: "error", msg: "Could not load the file. Check the connection and try again." });
      if (res.status === 413) return setSt({ s: "error", msg: "Too big to preview — download it to open it." });
      if (!res.ok) return setSt({ s: "error", msg: res.status === 404 ? "This file is not available." : "This file can't be opened now." });
      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX) return setSt({ s: "error", msg: "Too big to preview — download it to open it." });
      if (dead) return;
      try {
        if (kind === "word") {
          setSt({ s: "word" });
          await new Promise((r) => requestAnimationFrame(r));
          const el = docRef.current;
          if (!el || dead) return;
          const { renderAsync } = await import("docx-preview");
          await renderAsync(buf, el, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: true, experimental: false, useBase64URL: true, renderComments: false });
          cleanDoc(el);
        } else if (kind === "excel") {
          const sheets = ext === "csv" ? [csvSheet(new TextDecoder().decode(buf))] : await readXlsx(buf);
          if (!dead) setSt({ s: "excel", sheets });
        } else {
          const slides = await readPptx(buf, (u) => urls.current.push(u));
          if (!dead) setSt({ s: "powerpoint", slides });
        }
      } catch {
        if (!dead) setSt({ s: "error", msg: "This file could not be read for a preview. Download it to open it." });
      }
    })();
    const made = urls.current;
    return () => { dead = true; made.forEach((u) => URL.revokeObjectURL(u)); made.length = 0; };
  }, [id, kind, name]);

  if (st.s === "loading" || st.s === "word") {
    return (
      <div className="h-full overflow-auto">
        {st.s === "loading" && <p className="mt-16 text-center text-[14px] text-ink-500">Opening the preview…</p>}
        <div ref={docRef} className="docx-host" />
      </div>
    );
  }
  if (st.s === "error") {
    return (
      <div className="mx-auto mt-16 max-w-sm text-center text-[14px] text-ink-700">
        <p>{st.msg}</p>
        <a href={`/api/files/homework/${id}?download=1`} className="mt-3 inline-block font-medium text-[#0F6CBD] hover:underline">Download {name}</a>
      </div>
    );
  }
  if (st.s === "excel") {
    const sh = st.sheets[Math.min(tab, st.sheets.length - 1)];
    return (
      <div className="flex h-full flex-col">
        {st.sheets.length > 1 && (
          <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-ink-200 bg-white px-2 pt-2 text-[13px]" role="tablist">
            {st.sheets.map((s, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)}
                className={`shrink-0 rounded-t px-3 py-1 ${i === tab ? "bg-ink-100 font-medium" : "text-ink-500 hover:bg-ink-50"}`}>{s.name}</button>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto bg-white">
          {sh && sh.rows.length ? (
            <table className="border-collapse text-[12px]">
              <tbody>
                {sh.rows.map((r, i) => (
                  <tr key={i}>
                    <td className="sticky left-0 border border-ink-200 bg-ink-50 px-2 text-right tabular text-ink-500">{i + 1}</td>
                    {r.map((c, j) => <td key={j} className="max-w-[320px] truncate whitespace-pre border border-ink-200 px-2 py-0.5" title={c}>{c}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="p-6 text-[13px] text-ink-500">This sheet is empty.</p>}
          {sh && (sh.moreRows || sh.moreCols) && (
            <p className="p-3 text-[12px] text-ink-500">
              Showing the first {sh.moreRows ? `${ROWS} rows` : ""}{sh.moreRows && sh.moreCols ? " and " : ""}{sh.moreCols ? `${COLS} columns` : ""}. Download the file to see everything.
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="h-full space-y-4 overflow-auto p-4">
      {!st.slides.length && <p className="text-center text-[13px] text-ink-500">This presentation has no slides.</p>}
      {st.slides.map((sl) => (
        <section key={sl.n} className="mx-auto max-w-3xl rounded border border-ink-200 bg-white p-5 shadow-sm">
          <p className="mb-2 text-[11px] text-ink-500">Slide {sl.n}</p>
          {sl.lines.map((l, i) => l.title
            ? <h3 key={i} className="mb-2 text-[18px] font-semibold">{l.text}</h3>
            : <p key={i} className="text-[14px]" style={{ paddingLeft: `${l.level * 18}px` }}>{l.level > 0 || sl.lines.some((x) => x.title) ? "• " : ""}{l.text}</p>)}
          {sl.images.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- pictures read from the file itself, shown as local blobs */}
              {sl.images.map((u, i) => <img key={i} src={u} alt="" className="max-h-64 max-w-full rounded border border-ink-100 object-contain" />)}
            </div>
          )}
          {!sl.lines.length && !sl.images.length && <p className="text-[13px] text-ink-500">(No text on this slide)</p>}
        </section>
      ))}
      <p className="text-center text-[12px] text-ink-500">Text and pictures of each slide. Download the file to see the full design.</p>
    </div>
  );
}

// A Word file is drawn by docx-preview as ordinary page elements. Links that are not
// web or mail addresses are made inert, and nothing active is left in.
function cleanDoc(el: HTMLElement) {
  el.querySelectorAll("script, iframe, object, embed, form, input, button, link[rel=import]").forEach((n) => n.remove());
  el.querySelectorAll("*").forEach((n) => {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
  });
  el.querySelectorAll("a[href]").forEach((a) => {
    const h = a.getAttribute("href") ?? "";
    if (/^(https?:|mailto:|#)/i.test(h)) { if (!h.startsWith("#")) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); } }
    else a.removeAttribute("href");
  });
}

// ---- Excel ----

function csvSheet(text: string): Sheet {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return capped("Sheet 1", rows);
}

function capped(name: string, rows: string[][], more = false): Sheet {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const w = Math.min(width, COLS);
  return { name, rows: rows.slice(0, ROWS).map((r) => Array.from({ length: w }, (_, i) => r[i] ?? "")), moreRows: more || rows.length > ROWS, moreCols: width > COLS };
}

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const kids = (n: Element | Document, local: string) => Array.from(n.getElementsByTagNameNS("*", local));
const relId = (e: Element) => e.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? e.getAttribute("r:id") ?? "";

async function rels(zip: import("jszip"), part: string): Promise<Map<string, { target: string; type: string }>> {
  const dir = part.slice(0, part.lastIndexOf("/") + 1);
  const relPath = `${dir}_rels/${part.slice(dir.length)}.rels`;
  const out = new Map<string, { target: string; type: string }>();
  const f = zip.file(relPath);
  if (!f) return out;
  for (const r of kids(xml(await f.async("string")), "Relationship")) {
    const t = r.getAttribute("Target") ?? "";
    out.set(r.getAttribute("Id") ?? "", { target: t.startsWith("/") ? t.slice(1) : resolvePath(dir, t), type: r.getAttribute("Type") ?? "" });
  }
  return out;
}
function resolvePath(dir: string, rel: string) {
  const parts = (dir + rel).split("/");
  const out: string[] = [];
  for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
  return out.join("/");
}

const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function colIndex(ref: string) {
  const m = ref.match(/^([A-Z]+)/);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function serialDate(v: number, withTime: boolean) {
  const d = new Date(Math.round((v - 25569) * 86400000));
  const p = (x: number) => String(x).padStart(2, "0");
  const day = `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  return withTime && v % 1 ? `${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : day;
}

async function readXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const wbPath = "xl/workbook.xml";
  const wbFile = zip.file(wbPath);
  if (!wbFile) throw new Error("not a workbook");
  const wb = xml(await wbFile.async("string"));
  const wbRels = await rels(zip, wbPath);
  const ssFile = zip.file("xl/sharedStrings.xml");
  const shared = ssFile ? kids(xml(await ssFile.async("string")), "si").map((si) => kids(si, "t").map((t) => t.textContent ?? "").join("")) : [];
  // which cell styles are dates
  const dateStyle: boolean[] = [];
  const stFile = zip.file("xl/styles.xml");
  if (stFile) {
    const st = xml(await stFile.async("string"));
    const custom = new Map<number, string>();
    for (const f of kids(st, "numFmt")) custom.set(Number(f.getAttribute("numFmtId")), f.getAttribute("formatCode") ?? "");
    const xfs = kids(st, "cellXfs")[0];
    if (xfs) for (const xf of Array.from(xfs.children)) {
      const id = Number(xf.getAttribute("numFmtId") ?? 0);
      const code = (custom.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      dateStyle.push(DATE_IDS.has(id) || (/[dmy]/i.test(code) && !/^[#0.,%\s]*$/.test(code)));
    }
  }
  const out: Sheet[] = [];
  for (const s of kids(wb, "sheet")) {
    const path = wbRels.get(relId(s))?.target;
    const f = path ? zip.file(path) : null;
    if (!f) continue;
    const doc = xml(await f.async("string"));
    const rows: string[][] = [];
    let more = false;
    for (const r of kids(doc, "row")) {
      const ri = Number(r.getAttribute("r") ?? rows.length + 1) - 1;
      if (!(ri >= 0) || ri >= ROWS) { more = true; break; }
      const row: string[] = [];
      for (const c of kids(r, "c")) {
        const ci = colIndex(c.getAttribute("r") ?? "");
        const at = ci >= 0 ? ci : row.length;
        const t = c.getAttribute("t");
        const v = kids(c, "v")[0]?.textContent ?? "";
        let text: string;
        if (t === "s") text = shared[Number(v)] ?? "";
        else if (t === "inlineStr") text = kids(c, "t").map((x) => x.textContent ?? "").join("");
        else if (t === "b") text = v === "1" ? "TRUE" : "FALSE";
        else if (t === "str" || t === "e") text = v;
        else if (v !== "" && dateStyle[Number(c.getAttribute("s") ?? 0)]) text = serialDate(Number(v), true);
        else text = v !== "" && /^-?\d+\.\d{10,}$/.test(v) ? String(Math.round(Number(v) * 1e6) / 1e6) : v;
        if (at < COLS + 1) row[at] = text;
      }
      rows[ri] = Array.from(row, (x) => x ?? "");
    }
    out.push(capped(s.getAttribute("name") ?? `Sheet ${out.length + 1}`, Array.from(rows, (x) => x ?? []), more));
  }
  if (!out.length) throw new Error("no sheets");
  return out;
}

// ---- PowerPoint ----

const IMG = /\.(png|jpe?g|gif|webp|bmp)$/i;
async function readPptx(buf: ArrayBuffer, keep: (url: string) => void): Promise<Slide[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const presPath = "ppt/presentation.xml";
  const pf = zip.file(presPath);
  if (!pf) throw new Error("not a presentation");
  const pres = xml(await pf.async("string"));
  const presRels = await rels(zip, presPath);
  const order = kids(pres, "sldId").map((s) => presRels.get(relId(s))?.target).filter((x): x is string => !!x);
  const slides: Slide[] = [];
  for (const [i, path] of order.entries()) {
    const f = zip.file(path);
    if (!f) continue;
    const doc = xml(await f.async("string"));
    const lines: Slide["lines"] = [];
    for (const sp of kids(doc, "sp")) {
      const ph = kids(sp, "ph")[0]?.getAttribute("type") ?? "";
      const title = ph === "title" || ph === "ctrTitle";
      for (const p of kids(sp, "p")) {
        const text = kids(p, "t").map((t) => t.textContent ?? "").join("").trim();
        if (!text) continue;
        const lvl = Number(kids(p, "pPr")[0]?.getAttribute("lvl") ?? 0);
        lines.push({ text, level: title ? 0 : lvl, title });
      }
    }
    // table cells
    for (const tc of kids(doc, "tc")) {
      const text = kids(tc, "t").map((t) => t.textContent ?? "").join(" ").trim();
      if (text) lines.push({ text, level: 1, title: false });
    }
    const sr = await rels(zip, path);
    const images: string[] = [];
    for (const blip of kids(doc, "blip")) {
      const id = blip.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed") ?? blip.getAttribute("r:embed") ?? "";
      const target = sr.get(id)?.target;
      const img = target && IMG.test(target) ? zip.file(target) : null;
      if (!img || images.length >= 6) continue;
      const ext = (target!.match(IMG)?.[1] ?? "png").toLowerCase().replace("jpg", "jpeg");
      const url = URL.createObjectURL(new Blob([await img.async("arraybuffer")], { type: `image/${ext}` }));
      keep(url);
      images.push(url);
    }
    // titles first
    lines.sort((a, b) => Number(b.title) - Number(a.title));
    slides.push({ n: i + 1, lines, images });
  }
  return slides;
}
