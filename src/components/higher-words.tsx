"use client";
import { useEffect } from "react";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";

// Colleges and universities never read "school": after the page shows, any visible text that says school is
// reworded to college or university (text nodes are changed in place, so React is not disturbed).
// Server messages already use the right word; this catches the rest, including messages that arrive later.
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "CODE", "PRE"]);
const ATTRS = ["placeholder", "title", "aria-label", "alt"];

export function HigherWords() {
  const inst = useInst();
  useEffect(() => {
    if (inst === "school") return;
    const fixText = (n: Text) => {
      const p = n.parentElement;
      if (!p || SKIP.has(p.tagName) || p.isContentEditable) return;
      const v = n.nodeValue ?? "";
      if (!/school/i.test(v)) return;
      const r = higherWords(v, inst);
      if (r !== v) n.nodeValue = r;
    };
    const fixEl = (el: Element) => {
      for (const a of ATTRS) { const v = el.getAttribute(a); if (v && /school/i.test(v)) { const r = higherWords(v, inst); if (r !== v) el.setAttribute(a, r); } }
    };
    const walk = (root: Node) => {
      if (root.nodeType === 3) { fixText(root as Text); return; }
      if (root.nodeType !== 1) return;
      const el = root as Element;
      if (SKIP.has(el.tagName)) return;
      fixEl(el);
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeType === 3) fixText(n as Text); else if (!SKIP.has((n as Element).tagName)) fixEl(n as Element); }
    };
    walk(document.body);
    const t = higherWords(document.title, inst); if (t !== document.title) document.title = t;
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "characterData") fixText(m.target as Text);
        else if (m.type === "attributes") fixEl(m.target as Element);
        else m.addedNodes.forEach(walk);
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    return () => mo.disconnect();
  }, [inst]);
  return null;
}
