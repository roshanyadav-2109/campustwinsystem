"use client";
import { useEffect } from "react";
import { words } from "@/ui/cell-words";
import "./pages.css";
import "./white.css";
import "./rows.css";
import "./level.css";
import { needsHeading } from "./say";

// Tables on a phone (owner, 28 Dec 2026: no overflow, easy to understand). A list too wide for the screen turns into one block
// for each row: its name on top, then each value beside its heading; empty values are left out. Grids (timetables, marks one
// types in) keep their shape and slide sideways inside their own frame. Placed once in the shell, like TableTools: cells only
// get attributes, so React keeps owning its page. data-phone="keep" on a table leaves it alone.
type T = HTMLTableElement & { ptKey?: string; ptWay?: "stack" | "slide" | null };
const put = (e: Element, n: string, v: string | null) => { if (v === null) { if (e.hasAttribute(n)) e.removeAttribute(n); } else if (e.getAttribute(n) !== v) e.setAttribute(n, v); };
const GRID = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|^\d{1,2}([:.]\d{2})?$|^(period|p)\s?\d+$/i;

function way(t: T): "stack" | "slide" | null {
  const box = t.parentElement!.getBoundingClientRect(), wide = t.scrollWidth > box.width + 1 || t.getBoundingClientRect().right > innerWidth - 4;
  const heads = [...(t.tHead?.rows[0]?.cells ?? [])];
  const grid = t.tHead?.rows.length !== 1 || heads.some((h) => h.colSpan > 1) || heads.filter((h) => GRID.test(words(h))).length > 2
    || !!t.querySelector("tbody :is(input:not([type=checkbox], [type=hidden]), select, textarea, [contenteditable=true], [draggable=true])");
  if (grid) return wide ? "slide" : null;
  // a list that fits keeps its rows as they are (owner, 28 Dec 2026), unless it only fits because its words are broken over many lines
  return wide || [...(t.tBodies[0]?.rows ?? [])].slice(0, 12).some((r) => { const n = [...r.cells].filter((c) => c.offsetWidth > 0).length; return n > 2 && r.getBoundingClientRect().height > (n > 3 ? 60 : 72); }) ? "stack" : null;
}

const NOT_NAME = /^(roll|no\.?|s\.? ?no\.?|sr\.? ?no\.?|#|rank|date|day|time|when)$/i; // a block is called by what it is, not by its number or date

function label(t: T) {
  const heads = [...t.tHead!.rows[0].cells].map((h) => (h.dataset.ptOff ? null : h.querySelector(":scope > .sr-only:only-child") ? "" : words(h)));
  for (const body of t.tBodies) {
    let held: { left: number; text: string }[] = []; // cells that reach down over the next rows
    for (const r of body.rows) {
      let col = 0, title = false; const over: string[] = [], next: typeof held = [];
      for (const c of r.cells) {
        while (held[col]?.left > 0) { over.push(held[col].text); next[col] = { ...held[col], left: held[col].left - 1 }; col++; }
        const l = c.colSpan > 1 ? "" : heads[col], text = words(c), full = !!text || !!c.querySelector("img, svg, button, a, input, [role=img]");
        const off = l === null || !full;
        put(c, "data-l", off ? null : l && needsHeading(l, text) ? l : "");
        put(c, "data-do", !off && c.querySelector("button:not(:has(> svg:only-child)), input:not([type=checkbox]), select, a[class*=btn]") ? "" : null);
        const lead: boolean = !off && !title && !!text && !!l && !NOT_NAME.test(l) && !/^[\d\s.,/%₹+-]+$/.test(text);
        put(c, "data-lead", lead ? "" : null); title ||= lead;
        if (c.rowSpan > 1) next[col] = { left: c.rowSpan - 1, text };
        col += c.colSpan;
      }
      for (; col < held.length; col++) if (held[col]?.left > 0) { over.push(held[col].text); next[col] = { ...held[col], left: held[col].left - 1 }; }
      put(r, "data-under", over.filter(Boolean).join(", ") || null);
      held = next;
    }
  }
}

function run() {
  const phone = matchMedia("(max-width: 1023px)").matches;
  // more than two filters stand in one row that slides (rows.css)
  for (const bar of document.querySelectorAll("main .ct-filterbar")) put(bar, "data-many", phone && [...bar.children].filter((c) => !c.matches("input, form, .ml-auto, .kc-clear") && !c.querySelector("input[type=search]")).length > 2 ? "" : null);
  // the open tab of a long row is brought into view once
  if (phone) for (const row of document.querySelectorAll<HTMLElement & { ptAt?: string }>("main .ct-tabs")) {
    const on = row.querySelector<HTMLElement>("[aria-current], [aria-selected=true]"); if (!on || row.ptAt === on.textContent) continue;
    row.ptAt = on.textContent ?? ""; if (on.offsetLeft + on.offsetWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - 16;
  }
  for (const t of document.querySelectorAll<T>("main table")) {
    if (t.closest('[data-phone="keep"], .print-area, .kc-panel, .kc-dialog, .sheet') || !t.offsetParent && !t.ptWay) continue;
    if (!phone) { if (t.ptWay) { put(t, "data-phone", null); t.ptWay = null; t.ptKey = ""; } continue; }
    const key = `${innerWidth}:${t.rows.length}:${t.tHead?.rows[0]?.cells.length ?? 0}`;
    if (t.ptKey !== key) {
      put(t, "data-phone", null);
      // columns the page itself leaves out on a phone stay out
      for (const h of t.tHead?.rows[0]?.cells ?? []) put(h, "data-pt-off", getComputedStyle(h).display === "none" ? "1" : null);
      t.ptWay = way(t); t.ptKey = key;
      put(t, "data-phone", t.ptWay);
    }
    if (t.ptWay === "stack") label(t);
  }
}

export function PhoneTables() {
  useEffect(() => {
    const main = document.getElementById("main"); if (!main) return;
    let due = 0; const soon = () => { cancelAnimationFrame(due); due = requestAnimationFrame(run); };
    const watch = new MutationObserver(soon); watch.observe(main, { childList: true, subtree: true });
    window.addEventListener("resize", soon); soon();
    return () => { watch.disconnect(); window.removeEventListener("resize", soon); cancelAnimationFrame(due); };
  }, []);
  return null;
}
