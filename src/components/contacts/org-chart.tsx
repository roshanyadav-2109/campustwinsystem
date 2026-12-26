"use client";

// "Who to contact" > Hierarchy (owner, 25 Dec 2026): a top-down organisation chart. Cards are joined by lines from
// the one above to those under it. A level that fits stands side by side, the busy branches getting more of the width;
// a wider one wraps into rows inside one outlined box under its parent, and a branch that would be squeezed becomes
// an indented list with the full width. Nothing scrolls sideways.
import { useEffect, useMemo, useRef, useState } from "react";
import { telHref } from "@/lib/phone";
import type { OrgCard, OrgNode } from "@/lib/org-tree";
import { Btn, Face, Input } from "@/ui/parts";

const MIN = 240;   // the narrowest a column may be
const GAP = 12;
const LINE = "bg-[#c4c8ce]";
const Down = ({ h = 18 }: { h?: number }) => <div className={`mx-auto w-px ${LINE}`} style={{ height: h }} aria-hidden />;

type Info = { ids: Set<number>; text: string };
type View = { open: Set<string>; toggle: (k: string) => void; hits: Set<string>; info: Map<string, Info> };

// the width a node wants: a team of four or more people with nobody under them asks for two columns
function need(n: OrgNode, open: Set<string>): number {
  if (!n.kids.length || !open.has(n.key)) return MIN;
  if (n.kids.every((k) => !k.kids.length)) return n.kids.length >= 4 ? 2 * MIN + GAP + 26 : MIN;
  return Math.max(...n.kids.map((k) => need(k, open))) + 30;
}

function Card({ c, title }: { c: OrgCard; title?: string }) {
  // the second line is left out when the role or the heading above already says it
  const sub = c.sub && ![c.role, title ?? ""].some((t) => t.toLowerCase().includes(c.sub!.toLowerCase())) ? c.sub : null;
  return (
    <div className="flex min-w-0 items-start gap-3 px-3 py-2.5 text-left">
      <Face name={c.name} photo={c.photo} gender={c.gender} size={32} />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold leading-5 [overflow-wrap:anywhere]">{c.name}</p>
        <p className="text-[12.5px] leading-[18px] text-[var(--ct-muted,#6b7078)]">{c.role}</p>
        {sub && <p className="text-[12.5px] leading-[18px] text-[var(--ct-muted,#6b7078)]">{sub}</p>}
        {c.also && <p className="text-[12px] leading-[17px] text-[var(--ct-muted,#6b7078)]">Also: {c.also}</p>}
      </div>
      {c.phone && <a href={telHref(c.phone)} className="shrink-0 text-[12.5px] underline underline-offset-2" aria-label={`Call ${c.name}`}>Call</a>}
    </div>
  );
}

// the node itself: its people (or its heading), and the button that opens what is under it
function Box({ n, view }: { n: OrgNode; view: View }) {
  const open = view.open.has(n.key);
  const count = view.info.get(n.key)!.ids.size;
  const hit = view.hits.has(n.key);
  return (
    <div data-hit={hit || undefined} className={`mx-auto w-full rounded-[10px] border bg-white ${hit ? "border-[#17181b] ring-2 ring-[#17181b]" : "border-[#e3e5e8]"} ${n.cards.length > 1 ? "max-w-[560px]" : "max-w-[300px]"}`}>
      {n.title && <p className={`px-3 text-[13.5px] font-semibold ${n.cards.length ? "pt-2.5" : "py-2.5 text-center"}`}>{n.title}</p>}
      {n.cards.length > 0 && (
        <div className={n.cards.length > 1 ? "grid [grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr))]" : ""}>
          {n.cards.map((c) => <Card key={c.id} c={c} title={n.title} />)}
        </div>
      )}
      {n.kids.length > 0 && (
        <button type="button" onClick={() => view.toggle(n.key)} aria-expanded={open}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 border-t border-[#e3e5e8] px-3 py-1.5 text-[12.5px] font-medium hover:bg-[#f6f7f8]">
          {count} {count === 1 ? "person" : "people"}
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden className={open ? "rotate-180" : ""}><path d="M3 4.5 6 7.5 9 4.5" /></svg>
        </button>
      )}
    </div>
  );
}

function Branch({ n, width, view }: { n: OrgNode; width: number; view: View }) {
  return (
    <div className="min-w-0">
      <Box n={n} view={view} />
      {n.kids.length > 0 && view.open.has(n.key) && <Kids nodes={n.kids} width={width} view={view} />}
    </div>
  );
}

function Kids({ nodes, width, view }: { nodes: OrgNode[]; width: number; view: View }) {
  const n = nodes.length;
  const fits = Math.max(1, Math.floor((width + GAP) / (MIN + GAP)));
  const wants = nodes.map((k) => need(k, view.open));
  const spare = width - GAP * (n - 1) - wants.reduce((a, b) => a + b, 0);
  // one row, each joined to a bar under the parent; the spare width goes to the branches showing more people
  if (n === 1 || (n <= 6 && spare >= 0)) {
    const shown = nodes.map((k) => (view.open.has(k.key) ? view.info.get(k.key)!.ids.size : 0));
    const all = shown.reduce((a, b) => a + b, 0);
    const widths = wants.map((w, i) => (n === 1 ? width : w + spare * (all ? shown[i] / all : 1 / n)));
    return (
      <>
        <Down />
        <ul className="grid items-start" style={{ gridTemplateColumns: widths.map((w) => `minmax(0, ${Math.round(w)}fr)`).join(" "), columnGap: GAP }}>
          {nodes.map((k, i) => (
            <li key={k.key} className="relative min-w-0 pt-4">
              {n > 1 && <span aria-hidden className={`absolute top-0 h-px ${LINE}`} style={{ left: i === 0 ? "50%" : -GAP / 2, right: i === n - 1 ? "50%" : -GAP / 2 }} />}
              <span aria-hidden className={`absolute left-1/2 top-0 h-4 w-px ${LINE}`} />
              <Branch n={k} width={widths[i]} view={view} />
            </li>
          ))}
        </ul>
      </>
    );
  }
  const leaves = nodes.every((k) => !k.kids.length);
  // too many for one row: rows inside one box that hangs from the parent
  if (fits > 1 && (leaves || (n <= 8 && wants.every((w) => w === MIN)))) {
    const cols = Math.min(fits, n, 5);
    const each = (width - 26 - GAP * (cols - 1)) / cols;
    return (
      <>
        <Down />
        <ul className="grid items-start rounded-[12px] border border-[#c4c8ce] p-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: GAP }}>
          {nodes.map((k) => <li key={k.key} className="min-w-0"><Branch n={k} width={each} view={view} /></li>)}
        </ul>
      </>
    );
  }
  // an indented list with a line down the side
  return (
    <ul className="pt-3" style={{ marginLeft: 10 }}>
      {nodes.map((k, i) => (
        <li key={k.key} className="relative pb-3 pl-5 last:pb-0">
          <span aria-hidden className={`absolute left-0 w-px ${LINE}`} style={{ top: -12, bottom: i === n - 1 ? "auto" : 0, height: i === n - 1 ? 40 : undefined }} />
          <span aria-hidden className={`absolute left-0 top-7 h-px w-5 ${LINE}`} />
          <Branch n={k} width={width - 30} view={view} />
        </li>
      ))}
    </ul>
  );
}

// who is under each node (for the count), and what the node can be found by
function index(roots: OrgNode[]) {
  const info = new Map<string, Info>(), parent = new Map<string, string>(), branches: string[] = [], top: string[] = [];
  const walk = (n: OrgNode, depth: number): Set<number> => {
    const under = new Set<number>();
    for (const k of n.kids) {
      parent.set(k.key, n.key);
      for (const c of k.cards) under.add(c.id);
      for (const id of walk(k, depth + 1)) under.add(id);
    }
    if (n.kids.length) { branches.push(n.key); if (depth < 2) top.push(n.key); }
    info.set(n.key, { ids: under, text: [n.title, ...n.cards.flatMap((c) => [c.name, c.role, c.sub])].filter(Boolean).join(" ").toLowerCase() });
    return under;
  };
  roots.forEach((r) => walk(r, 0));
  return { info, parent, branches, top };
}

export function OrgChart({ roots, openAll = false }: { roots: OrgNode[]; openAll?: boolean }) {
  const { info, parent, branches, top } = useMemo(() => index(roots), [roots]);
  const [open, setOpen] = useState(() => new Set(openAll ? branches : top));
  const [q, setQ] = useState("");
  const [width, setWidth] = useState(1100);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const find = q.trim().toLowerCase();
  const hits = useMemo(() => new Set(find.length < 2 ? [] : [...info].filter(([, i]) => find.split(/\s+/).every((w) => i.text.includes(w))).map(([k]) => k)), [info, find]);
  const search = (value: string) => {
    setQ(value);
    const f = value.trim().toLowerCase();
    if (f.length < 2) return;
    const next = new Set(open);
    for (const [k, i] of info) if (f.split(/\s+/).every((w) => i.text.includes(w))) for (let p = parent.get(k); p; p = parent.get(p)) next.add(p);
    setOpen(next);
  };
  useEffect(() => {
    if (hits.size) box.current?.querySelector("[data-hit]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [hits]);

  const toggle = (k: string) => setOpen((s) => { const next = new Set(s); if (!next.delete(k)) next.add(k); return next; });
  const view: View = { open, toggle, hits, info };

  if (!roots.length) return <p className="text-[14px] text-[var(--ct-muted,#6b7078)]">No one is listed yet</p>;
  return (
    <section className="pb-6" aria-label="Hierarchy of the institution">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input type="search" aria-label="Find a person or role" placeholder="Find a person or role" value={q} onChange={(e) => search(e.target.value)} className="w-72! max-sm:w-full!" />
        {find.length >= 2 && <span className="text-[13px] text-[var(--ct-muted,#6b7078)]" role="status">{hits.size ? `${hits.size} found` : "No match"}</span>}
        <div className="ml-auto flex gap-2">
          <Btn onClick={() => setOpen(new Set(branches))}>Expand all</Btn>
          <Btn onClick={() => setOpen(new Set())}>Collapse all</Btn>
        </div>
      </div>
      <div ref={box} className="min-w-0 space-y-6">
        {roots.map((r) => (
          <div key={r.key}>
            {r.heading && <h2 className="ct-h2 mb-3">{r.heading}</h2>}
            <Branch n={r} width={width} view={view} />
          </div>
        ))}
      </div>
    </section>
  );
}
