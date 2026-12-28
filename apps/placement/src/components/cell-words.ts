const BLOCK = /^(DIV|P|LI|UL|OL|SMALL|BR|DT|DD|H[1-6])$/;
/** the first line a cell shows, without initials, icons and words meant only for screen readers */
export function words(cell: Element): string {
  const lines = [""];
  const walk = (n: Node, all: boolean) => {
    if (n.nodeType === 3) { lines[lines.length - 1] += n.textContent; return; }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement;
    if (/^(SVG|STYLE|SCRIPT|IMG|BUTTON)$/i.test(e.tagName) || (!all && (e.getAttribute("aria-hidden") === "true" || e.classList.contains("sr-only")))) return;
    const block = BLOCK.test(e.tagName) || e.classList.contains("block");
    if (block) lines.push("");
    e.childNodes.forEach((c) => walk(c, all));
    if (block) lines.push("");
  };
  const first = () => lines.map((l) => l.replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  cell.childNodes.forEach((c) => walk(c, false));
  if (first()) return first();
  lines.splice(0, lines.length, ""); cell.childNodes.forEach((c) => walk(c, true));
  return first();
}
