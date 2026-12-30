// Twin Agent's eyes: the open page as a person sees it, in words, with a number on everything that can be pressed or filled. Nothing is
// prepared for any page: whatever is on the screen can be worked with. The numbers hold only until the next look.
export type View = { url: string; text: string; /** what the numbers stand for */ at: HTMLElement[]; more: boolean };

const ACT = "a[href],button,input,select,textarea,summary,[role=button],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=menuitem],[role=combobox],[contenteditable=true]";
const LAYER = "dialog[open],[role=dialog],[role=alertdialog],[role=listbox],[role=menu],[popover]:popover-open";
const WINDOW = 11_000;
const ours = (e: Element) => !!e.closest(".twd-root,.twd-cursor,.twd-shield");
export const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const shown = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };

/** What a thing is called: its own label first, then its words. */
export function called(e: HTMLElement): string {
  const by = e.getAttribute("aria-labelledby")?.split(/\s+/).map((i) => norm(document.getElementById(i)?.textContent)).filter(Boolean).join(" ");
  const field = e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement;
  const label = field ? [...(e.labels ?? [])].map((l) => norm([...l.childNodes].filter((n) => !(n instanceof Element && (n === e || n.contains(e)))).map((n) => n.textContent).join(" ")) || norm(l.textContent)).find(Boolean) : "";
  return cut(norm(e.getAttribute("aria-label")) || by || label || (field ? "" : norm(e.innerText)) || norm(e.getAttribute("placeholder")) || norm(e.getAttribute("title")) || norm(e.querySelector("img")?.getAttribute("alt")) || norm(e.getAttribute("name")), 140);
}

function line(e: HTMLElement, i: number): string {
  const off = (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true" ? " cannot be used now" : "", name = `"${called(e)}"`;
  if (e instanceof HTMLSelectElement) return `[${i} list ${name} now "${norm(e.selectedOptions[0]?.text)}" choices: ${[...e.options].slice(0, 60).map((o) => norm(o.text)).join("; ")}${off}]`;
  if (e instanceof HTMLTextAreaElement) return `[${i} long text ${name}${e.required ? " needed" : ""} now "${cut(norm(e.value), 200)}"${off}]`;
  if (e instanceof HTMLInputElement) {
    if (e.type === "checkbox" || e.type === "radio") return `[${i} ${e.type === "radio" ? "one of" : "tick"} ${name} ${e.checked ? "on" : "off"}${off}]`;
    if (e.type === "file") return `[${i} file ${name}, only the person can choose it]`;
    if (e.type === "password") return `[${i} password ${name}, only the person can fill it]`;
    if (e.type === "submit" || e.type === "button") return `[${i} button "${norm(e.value) || called(e)}"${off}]`;
    return `[${i} ${e.type === "text" ? "text" : `${e.type} text`} ${name}${e.required ? " needed" : ""} now "${cut(e.value, 120)}"${e.min ? ` from ${e.min}` : ""}${e.max ? ` to ${e.max}` : ""}${off}]`;
  }
  const role = e.getAttribute("role"), on = ["aria-checked", "aria-selected", "aria-pressed"].map((k) => e.getAttribute(k)).find((v) => v !== null), cur = e.getAttribute("aria-current");
  const kind = role === "switch" || role === "checkbox" ? "tick" : role === "tab" ? "tab" : role === "option" || role === "radio" ? "one of" : e.matches("a[href]") ? "link" : "button";
  return `[${i} ${kind} ${name}${on === "true" || (cur && cur !== "false") ? " on" : on === "false" ? " off" : ""}${e.getAttribute("aria-expanded") === "true" ? " open" : ""}${off}]`;
}

/** from: how far down to begin, for a long page */
export function look(from = 0): View {
  const layers = [...document.querySelectorAll<HTMLElement>(LAYER)].filter((e) => !ours(e) && shown(e)), top = layers.filter((e) => !layers.some((x) => x !== e && x.contains(e)));
  const modal = top.some((e) => e.matches("dialog,[aria-modal=true]")), main = document.querySelector<HTMLElement>("main") ?? document.body;
  const roots = modal ? top : [main, ...top.filter((e) => !main.contains(e))];
  const at: HTMLElement[] = [], out: string[] = []; let buf = "";
  const flush = () => { const t = buf.replace(/[ \t]+/g, " ").replace(/^[ |]+|[ |]+$/g, ""); if (t && t !== out.at(-1)) out.push(t); buf = ""; };
  const walk = (n: Node, row: boolean) => {
    if (n.nodeType === 3) { buf += n.textContent?.replace(/\s+/g, " ") ?? ""; return; }
    if (!(n instanceof HTMLElement) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.tagName) || n.matches(".twd-root,.twd-cursor,.twd-shield")) return;
    const act = n.matches(ACT);
    // a hidden tick box or file box still counts: its label is what one presses
    if (act && n instanceof HTMLInputElement && n.type !== "hidden" && /checkbox|radio|file/.test(n.type)) { if (n.closest("label")?.getClientRects().length || n.getClientRects().length) buf += ` ${line(n, at.push(n) - 1)} `; return; }
    if (!n.getClientRects().length && getComputedStyle(n).display !== "contents") return;
    if (n.getAttribute("aria-hidden") === "true") return;
    const css = getComputedStyle(n); if (css.visibility === "hidden") return;
    if (act) { buf += ` ${line(n, at.push(n) - 1)} `; return; }
    const cell = /^(TD|TH)$/.test(n.tagName), isRow = n.tagName === "TR" || n.getAttribute("role") === "row", block = !row && !cell && css.display !== "inline" && css.display !== "contents" && css.display !== "inline-block", head = /^H[1-4]$/.test(n.tagName);
    if (block || isRow) flush(); if (head) buf += "## ";
    for (const c of n.childNodes) walk(c, row || isRow);
    if (cell) buf += " | "; else if (row) buf += " "; if (block || isRow) flush();
  };
  for (const r of roots) { if (r !== main) { flush(); out.push(`--- ${modal ? "open window" : "open list"}: ${norm(r.getAttribute("aria-label") || r.querySelector<HTMLElement>("h1,h2,h3")?.innerText).slice(0, 60)}`); } walk(r, false); flush(); }
  const all = out.join("\n"), text = all.slice(from, from + WINDOW);
  return { url: location.pathname + location.search, text, at, more: all.length > from + WINDOW };
}

/** Waits until the page has stopped changing. */
export async function settled(alive: () => void, most = 9000): Promise<void> {
  let last = Date.now(); const m = new MutationObserver((l) => { if (l.some((x) => !ours(x.target instanceof Element ? x.target : x.target.parentElement ?? document.body))) last = Date.now(); });
  m.observe(document.body, { childList: true, subtree: true, characterData: true });
  try { for (const end = Date.now() + most; Date.now() < end && (Date.now() - last < 380 || [...document.querySelectorAll("main [aria-busy=true],main [aria-label=Loading],main .ct-skel")].some((e) => e.getClientRects().length));) { alive(); await new Promise((r) => setTimeout(r, 90)); } } finally { m.disconnect(); }
}

/** mine: only the person may press it (money, passwords, signing out). sure: it sends, saves or removes something, so the person is asked first. */
export function weight(e: HTMLElement): "free" | "sure" | "mine" {
  const name = called(e).toLowerCase(), form = e.closest("form"), field = "input:not([type=hidden]):not([type=search]),select,textarea";
  if (/\b(pay|pay now|recharge|checkout|buy|sign out|log ?out|password|pin|passkey|start test|start exam|submit test|submit exam|attempt|try again)\b/.test(name)) return "mine";
  if (e instanceof HTMLInputElement && /password|file/.test(e.type)) return "mine";
  if (e.matches("a[href]")) return "free";
  if (e.getAttribute("role") === "switch") return "sure";
  if (e.matches("input:not([type=submit]):not([type=button]),select,textarea,[role=tab],[role=option],[role=radio],[role=combobox],summary")) return "free";
  if (/^(cancel|close|back|clear|reset|next|previous|show|filter|search|open|view|edit|details)\b/.test(name) && !(form && (e as HTMLButtonElement).type === "submit" && name.startsWith("next"))) return "free";
  if (/\b(send|submit|save|post|publish|delete|remove|withdraw|approve|reject|accept|decline|confirm|mark|finish|issue|assign|share|upload|cancel|promote|freeze|lock|enrol|register|join|leave club|vote|book|return|collect|generate|import|invite|allow|block|disable|enable|switch|turn|set|give|record|start|end|stop|run|pay|refund|reopen|open to|move|change|replace|copy|apply|reset|restore|archive|close)\b/.test(name) && (e.closest(LAYER) || !/^(add|new|create|set|give|start|record|apply)\b/.test(name) || form)) return "sure";
  // the button that ends a form that has something in it ("Apply", "Add", "Create")
  if (form && (e as HTMLButtonElement).type === "submit" && form.getAttribute("role") !== "search" && form.method !== "get" && form.querySelector(field)) return "sure";
  // in an open window with something filled in, whatever is not plainly a way out or a small tool is taken as the end of it: when in doubt, ask
  const w = e.closest(LAYER), all = w ? [...w.querySelectorAll<HTMLElement>("button")].filter((b) => shown(b) && !ours(b)) : [];
  return w?.querySelector(field) && !e.hasAttribute("aria-haspopup") && !e.hasAttribute("aria-expanded") && all.slice(-2).includes(e) ? "sure" : "free";
}
