"use client";
import { useState } from "react";
import { btnGhost, inputBase } from "@/components/ui";

type Hit = { id: number; title: string; slug: string; audience: string; published: boolean; excerpt: string; public_code: string | null };

// Next to the reply box: search the knowledge base and put an article into the reply. Usage:
//   <ArticlePicker target="reply-body" />       (target = id of the reply textarea)
// A public article goes in as its title and link; an article for agents or requesters only goes in as its text.
export function ArticlePicker({ target }: { target: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function search() {
    setBusy(true);
    try {
      const r = await fetch(`/articles/search?q=${encodeURIComponent(q.slice(0, 100))}`);
      setHits(r.ok ? ((await r.json()) as Hit[]) : []);
    } catch { setHits([]); } finally { setBusy(false); }
  }
  async function put(h: Hit) {
    const el = document.getElementById(target) as HTMLTextAreaElement | null;
    if (!el) return;
    let text: string;
    if (h.audience === "public" && h.published && h.public_code) text = `${h.title}: ${window.location.origin}/help/${h.public_code}/kb/${h.slug}`;
    else {
      const r = await fetch(`/articles/search?id=${h.id}`);
      const a = r.ok ? ((await r.json()) as { body: string } | null) : null;
      text = a?.body ?? h.excerpt;
    }
    const s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, s) + text + el.value.slice(e);
    // set through the native setter so React sees the change
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
  }

  return (
    <details className="rounded-md border border-cx-line bg-cx-card px-3 py-2">
      <summary className="cursor-pointer text-[13px] font-medium text-cx-text-2">Add a help article</summary>
      <div className="mt-2 flex gap-2">
        <label htmlFor="kb-q" className="sr-only">Search articles</label>
        <input id="kb-q" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} placeholder="Search articles" className={`${inputBase} w-full`} />
        <button type="button" onClick={() => void search()} disabled={busy} className={btnGhost}>{busy ? "Searching" : "Search"}</button>
      </div>
      {hits && (
        <ul className="mt-2 divide-y divide-cx-line">
          {hits.length === 0 && <li className="py-2 text-[13px] text-cx-muted">No articles found.</li>}
          {hits.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
              <span className="min-w-0"><span className="font-medium text-cx-text">{h.title}</span><span className="ml-2 text-cx-muted">{h.audience === "public" ? "public" : h.audience === "agents" ? "staff only" : "people with a request"}</span></span>
              <button type="button" onClick={() => void put(h)} className={btnGhost}>Insert</button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
