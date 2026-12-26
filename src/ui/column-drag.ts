"use client";
import { useRef } from "react";
import { flushSync } from "react-dom";

// Dragging a table column (owner, 26 Dec 2026): the whole column lifts and follows the pointer, the others slide aside to
// open its place, and on letting go it glides in. Only transforms move while dragging, so nothing is laid out again; the
// real order changes once, at the end, exactly where the columns already stand, so there is no jump.
const GLIDE = 220, EASE = "cubic-bezier(.2,.8,.2,1)";

export function useColumnDrag(count: number, onMove: (from: number, to: number) => void) {
  const table = useRef<HTMLTableElement>(null);
  const moved = useRef(false), busy = useRef(false);

  /** true right after a drag, so the click that ends it does not open the heading's menu */
  const wasDrag = () => { const m = moved.current; moved.current = false; return m; };

  const start = (e: React.PointerEvent<HTMLElement>, from: number) => {
    const el = table.current, target = e.target as HTMLElement;
    moved.current = false;
    // a finger scrolls the page unless it starts on the dots
    if (!el || busy.current || e.button !== 0 || target.closest(".ct-st-menu") || (e.pointerType === "touch" && !target.closest(".ct-st-grip"))) return;
    const rows = [...el.rows].filter((r) => r.cells.length >= count && ![...r.cells].some((c) => c.colSpan > 1));
    const cols = Array.from({ length: count }, (_, i) => rows.map((r) => r.cells[i]));
    const box = cols.map((c) => { const r = c[0].getBoundingClientRect(); return { left: r.left, width: r.width }; });
    const x0 = e.clientX, id = e.pointerId, still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const min = box[0].left - box[from].left, max = box[count - 1].left + box[count - 1].width - box[from].left - box[from].width;
    let to = from, dx = 0, on = false, frame = 0;
    const slide = (i: number, x: number) => { for (const c of cols[i]) c.style.transform = x ? `translateX(${x}px)` : ""; };
    const place = () => {
      frame = 0;
      slide(from, dx);
      const left = box[from].left + dx, right = left + box[from].width;
      // a neighbour gives way once the lifted column covers its middle
      let next = from;
      for (let i = 0; i < count; i++) {
        const mid = box[i].left + box[i].width / 2;
        if (i > from && right > mid) next = i;
        if (i < from && left < mid) { next = i; break; }
      }
      if (next === to) return;
      to = next;
      for (let i = 0; i < count; i++) if (i !== from) slide(i, i > from && i <= to ? -box[from].width : i < from && i >= to ? box[from].width : 0);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const d = ev.clientX - x0;
      if (!on) {
        if (Math.abs(d) < 5) return;
        on = true; moved.current = true; el.dataset.moving = "";
        cols.forEach((c, i) => c.forEach((cell, k) => {
          if (i === from) { cell.dataset.lift = k === 0 ? "top" : k === rows.length - 1 ? "end" : ""; }
          else if (!still) cell.style.transition = `transform ${GLIDE}ms ${EASE}`;
        }));
      }
      ev.preventDefault();
      dx = Math.min(max, Math.max(min, d));
      frame ||= requestAnimationFrame(place);
    };
    const clear = () => { cols.forEach((c) => c.forEach((cell) => { cell.style.transform = ""; cell.style.transition = ""; delete cell.dataset.lift; })); delete el.dataset.moving; busy.current = false; };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", off); window.removeEventListener("keydown", key);
      if (!on) return;
      if (frame) { cancelAnimationFrame(frame); place(); }
      busy.current = true;
      if (!keep) { to = from; for (let i = 0; i < count; i++) if (i !== from) slide(i, 0); }
      // where it will stand: past the columns that gave way
      let rest = 0;
      for (let i = from + 1; i <= to; i++) rest += box[i].width;
      for (let i = to; i < from; i++) rest -= box[i].width;
      for (const c of cols[from]) if (!still) c.style.transition = `transform ${GLIDE}ms ${EASE}`;
      slide(from, rest);
      window.setTimeout(() => { if (to !== from) flushSync(() => onMove(from, to)); clear(); }, still ? 0 : GLIDE);
      // the click of this same drag comes at once; later clicks are real ones
      window.setTimeout(() => { moved.current = false; }, 0);
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === id) end(true); };
    const off = (ev: PointerEvent) => { if (ev.pointerId === id) end(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") end(false); };
    window.addEventListener("pointermove", move, { passive: false }); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", off); window.addEventListener("keydown", key);
  };
  return { table, start, wasDrag };
}
