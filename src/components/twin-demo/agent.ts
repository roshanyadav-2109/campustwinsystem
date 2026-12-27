// Twin Agent step-runner (investor demo, demo builds only). SAME FILE in CampusTwin and every Eternity app. It drives the real
// page like a person would: an orange cursor moves, fields are typed at human speed, options picked, a bundled sample file
// attached, buttons pressed. Progress is kept in sessionStorage so a full page load resumes at the next step. A step whose
// target does not appear in time is narrated and skipped, never stalled. The person can take the page over at any moment and give it
// back, and a form that goes to other people always ends in their hands.
import type { Scenario, Step, Target, TwinCtx, When } from "./scenarios";
import { words } from "./brain";
import { speak } from "./voice";

export type LogLine = { text: string; state: "active" | "done" | "skip" };
export type AgentState = {
  /** paused: the person has the page. hand: paused for good, only the last press is left, and that is theirs. */
  phase: "idle" | "run" | "paused" | "hand" | "done";
  ctx: TwinCtx | null;
  scenario: Scenario | null;
  step: number;
  log: LogLine[];
  /** what it read on the pages, for its answer */
  found: string[];
  origin: string;
  cx: number;
  cy: number;
  at: number;
};

const KEY = "twd-agent-v3";
const empty = (): AgentState => ({ phase: "idle", ctx: null, scenario: null, step: 0, log: [], found: [], origin: "", cx: -1, cy: -1, at: 0 });

/** Demo builds on demo addresses only: the flag is inlined at build, the address is checked in the browser. */
export function demoAllowed(): boolean {
  if (process.env.NEXT_PUBLIC_ETERNITY_SANDBOX !== "1") return false;
  if (typeof location === "undefined") return false;
  const h = location.hostname;
  return /-sbx\.campustwin\.org$/.test(h) || h === "demo.campustwin.org" || h === "localhost";
}

let state: AgentState = empty();
let token = 0;
const subs = new Set<() => void>();
const emit = () => { state = { ...state }; subs.forEach((f) => f()); };
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const snapshot = () => state;

// The page changes inside the product, as when a menu link is pressed; without a router the whole page loads and resume() goes on.
let router: ((path: string) => void) | null = null;
export const setRouter = (f: ((path: string) => void) | null) => { router = f; };

function save(ahead = 0) {
  try {
    if (state.phase === "run" || state.phase === "paused") {
      sessionStorage.setItem(KEY, JSON.stringify({ ctx: state.ctx, scenario: state.scenario, found: state.found, step: state.step + ahead, log: state.log, origin: state.origin, cx: state.cx, cy: state.cy, at: Date.now(), phase: state.phase }));
    } else sessionStorage.removeItem(KEY);
  } catch { /* storage off */ }
}

export const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class Stopped extends Error {}
function alive(t: number) { if (t !== token || state.phase !== "run") throw new Stopped(); }
async function nap(ms: number, t: number) { const end = Date.now() + ms; while (Date.now() < end) { alive(t); await sleep(Math.min(120, end - Date.now())); } alive(t); }

// ---------- DOM helpers ----------
const ours = (el: Element) => !!el.closest(".twd-root, .twd-cursor, .twd-shield");
function visible(el: Element) {
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
}
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

export function find(t: Target): HTMLElement | null {
  let list: Element[] = [];
  if (t.twin) list = [...document.querySelectorAll(`[data-twin="${t.twin}"]`)];
  else if (t.sel) list = [...document.querySelectorAll(t.sel)];
  else if (t.text) list = [...document.querySelectorAll(t.within ?? "button, a, label, [role=status], [role=alert]")];
  list = list.filter((e) => !ours(e));
  if (t.text) {
    const want = t.text.toLowerCase().split("|");
    list = list.filter((e) => { const has = norm(e.textContent).toLowerCase(); return want.some((w) => has.includes(w)); });
  }
  // a hidden file input or checkbox is fine: its label is what the cursor goes to
  return (list.find((e) => visible(e)) ?? list.find((e) => e instanceof HTMLInputElement) ?? null) as HTMLElement | null;
}

/** What the cursor points at: the element, or the visible label of a hidden input. */
function face(el: HTMLElement): HTMLElement {
  if (visible(el)) return el;
  if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l && visible(l)) return l as HTMLElement; }
  const p = el.closest("label"); if (p && visible(p)) return p as HTMLElement;
  return el.parentElement ?? el;
}

async function waitFor(t: Target, ms: number, tk: number): Promise<HTMLElement | null> {
  const end = Date.now() + ms;
  for (;;) {
    alive(tk);
    const el = find(t);
    if (el) return el;
    if (Date.now() > end) return null;
    await sleep(150);
  }
}

async function whenOk(w: When | undefined, tk: number): Promise<boolean> {
  if (!w) return true;
  await nap(500, tk);
  if (w.path && !new RegExp(w.path).test(location.pathname)) return false;
  if (w.exists && !(await waitFor(w.exists, 2500, tk))) return false;
  if (w.missing && find(w.missing)) return false;
  return true;
}

function setValue(el: HTMLElement, v: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// ---------- the cursor ----------
const CURSOR_SVG = `<svg width="30" height="40" viewBox="0 0 26 36" aria-hidden="true"><defs><linearGradient id="twd-cur" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#ffae2e"/><stop offset=".5" stop-color="#ff7a18"/><stop offset="1" stop-color="#d92a08"/></linearGradient></defs><path d="M2 2 L2 28 L8.6 22 L13 32.4 L17.6 30.4 L13.3 20.4 L22.4 20.4 Z" fill="url(#twd-cur)" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
function cursorEl(): HTMLElement {
  let c = document.querySelector<HTMLElement>(".twd-cursor");
  if (!c) {
    c = document.createElement("div");
    c.className = "twd-cursor";
    c.innerHTML = `<div class="twd-ring"></div>${CURSOR_SVG}<div class="twd-chip" hidden></div>`;
    document.body.appendChild(c);
    if (state.cx < 0) { state.cx = innerWidth * 0.6; state.cy = innerHeight * 0.55; }
    c.style.transform = `translate(${state.cx}px, ${state.cy}px)`;
  }
  return c;
}
export function removeCursor() { document.querySelector(".twd-cursor")?.remove(); }

const eio = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
async function moveTo(x: number, y: number, tk: number) {
  const c = cursorEl();
  const x0 = state.cx, y0 = state.cy, dist = Math.hypot(x - x0, y - y0);
  if (reduced() || dist < 4) { state.cx = x; state.cy = y; c.style.transform = `translate(${x}px, ${y}px)`; return; }
  const ms = Math.min(1100, 380 + dist * 0.7), t0 = performance.now();
  await new Promise<void>((done) => {
    const f = (now: number) => {
      if (tk !== token) return done();
      const p = Math.min(1, (now - t0) / ms), e = eio(p);
      const cx = x0 + (x - x0) * e, cy = y0 + (y - y0) * e - Math.sin(p * Math.PI) * Math.min(60, dist * 0.08);
      c.style.transform = `translate(${cx}px, ${cy}px)`;
      if (p < 1) requestAnimationFrame(f); else done();
    };
    requestAnimationFrame(f);
  });
  state.cx = x; state.cy = y;
}
async function pointAt(el: HTMLElement, tk: number) {
  const f = face(el);
  f.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
  await nap(reduced() ? 60 : 420, tk);
  const r = f.getBoundingClientRect();
  await moveTo(r.left + Math.min(r.width / 2, 60), r.top + r.height / 2, tk);
}
function pulse() {
  const c = cursorEl();
  c.classList.remove("twd-click"); void c.offsetWidth; c.classList.add("twd-click");
}
function mark(el: HTMLElement, ms = 1400) {
  const f = face(el);
  f.classList.add("twd-mark");
  setTimeout(() => f.classList.remove("twd-mark"), ms);
}

// ---------- the steps ----------
async function rewrite(text: string, how: "sections" | "codes" | undefined): Promise<string> {
  if (how === "sections") {
    const s = document.querySelector<HTMLElement>("[data-twin-section]")?.dataset.twinSection;
    if (!s) throw new Error("no class-section found here");
    return text.split("{{SECTION}}").join(s);
  }
  if (how === "codes") {
    const codes = (document.querySelector<HTMLElement>("[data-twin-codes]")?.dataset.twinCodes ?? "").split(",").filter(Boolean);
    if (!codes.length) throw new Error("no employee codes found here");
    return text.replace(/\{\{E(\d+)\}\}/g, (_, n) => codes[(Number(n) - 1) % codes.length]);
  }
  return text;
}

// what a person would read out under a heading: not its buttons, links without a figure, form labels or the heads of a table
const PASS = "button, label, select, textarea, thead, svg, script, style, h2, h3, .sr-only, [aria-hidden=true]";
/** One row of a table in words: its name, then its last figure with the head it stands under. */
function rowSaid(row: Element): string {
  const table = row.closest("table");
  const cells = [...row.children].map((c) => norm((c as HTMLElement).innerText)), heads = [...table!.querySelectorAll("thead th")].map((c) => norm((c as HTMLElement).innerText));
  const at = cells.findLastIndex((c) => /^[₹\d][\d,./% ]*(?:days?|hours?)?$/.test(c)), first = cells.find(Boolean) ?? "";
  return at > 0 ? `${first}, ${heads[at] ? `${heads[at].toLowerCase()} ` : ""}${cells[at]}` : first;
}
function saidUnder(box: HTMLElement): string {
  const row = box.querySelector("table tbody tr");
  if (row) return rowSaid(row);
  const out: string[] = [], walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n && out.length < 2; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!el || !norm(n.textContent) || el.closest(PASS) || !visible(el)) continue;
    const t = norm(el.innerText); // the whole line the words stand in, so that "₹" and "1,200" stay together
    if (!t || t === out[0] || (el.closest("a") && !/\d/.test(t) && !/\d/.test(norm((el.closest("a") as HTMLElement).innerText)))) continue;
    out.push(t);
  }
  const [x = "", y = ""] = out;
  return !/\d/.test(x) && y.length <= 14 && /\d/.test(y) ? `${x} ${y}` : x;
}

/** The open page in a few lines: each heading with what stands under it, or the first rows of its list. */
function blocks(): { el: HTMLElement; text: string }[] {
  const out: { el: HTMLElement; text: string }[] = [];
  for (const h of document.querySelectorAll<HTMLElement>("main h2")) {
    const name = norm(h.innerText);
    if (!name || name.length > 60 || ours(h) || !visible(h) || h.closest("[role=dialog]")) continue;
    let box: HTMLElement = h;
    while (box.parentElement && box.parentElement.tagName !== "MAIN" && norm(box.innerText).length <= name.length + 1) box = box.parentElement;
    if (box === h || box.querySelectorAll("h2").length > 1) continue;
    const under = saidUnder(box).replace(/[.:]+$/, "");
    out.push({ el: box, text: under && under.length <= 60 ? `${name}: ${under}` : name });
  }
  if (out.length) return out;
  const lines = [...document.querySelectorAll<HTMLElement>("main table tbody tr")].filter((e) => visible(e) && rowSaid(e));
  if (lines.length) return lines.slice(0, 3).map((el) => ({ el, text: rowSaid(el) }));
  const rows = [...document.querySelectorAll<HTMLElement>('main [aria-label^="Details, "]')].filter((e) => visible(e));
  if (!rows.length) { // nothing listed: what the page says about it ("No one is overdue")
    const p = [...document.querySelectorAll<HTMLElement>("main p, main td")].find((e) => visible(e) && !ours(e) && /^(no|nothing|nobody|all|every)\b/i.test(norm(e.innerText)) && norm(e.innerText).length <= 90);
    return p ? [{ el: p, text: norm(p.innerText).replace(/\.$/, "") }] : [];
  }
  return rows.slice(0, 2).map((el) => ({ el: el.closest<HTMLElement>("tr, li, [role=row]") ?? el, text: (el.getAttribute("aria-label") ?? "").replace("Details, ", "") }));
}

const note = (text: string) => { markLast("done"); state.log = [...state.log, { text, state: "active" }]; emit(); };

async function perform(s: Step, tk: number): Promise<"ok" | "skip"> {
  const typing = (n: number) => (reduced() ? 0 : 35 + Math.random() * 45) * (n > 0 ? 1 : 0);
  switch (s.do) {
    case "say": await nap(700, tk); return "ok";
    case "pause": await nap(s.ms, tk); return "ok";
    case "go": {
      if (!s.path.startsWith("/") || s.path.startsWith("//")) return "skip"; // same site only
      const from = location.pathname;
      if (from === s.path) { scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }); await nap(400, tk); return "ok"; }
      save(1); // if the whole page loads instead, the next page goes on at the following step
      const link = [...document.querySelectorAll<HTMLAnchorElement>("nav a[href], aside a[href]")]
        .find((a) => !ours(a) && visible(a) && a.target !== "_blank" && a.origin === location.origin && a.pathname === s.path);
      if (link) { await pointAt(link, tk); pulse(); await nap(180, tk); link.click(); }
      else if (router) router(s.path);
      else location.assign(s.path);
      for (const end = Date.now() + 12_000; location.pathname === from;) {
        if (Date.now() > end) { location.assign(s.path); await nap(15_000, tk); return "skip"; }
        await nap(150, tk);
      }
      await waitFor({ sel: "main" }, 6000, tk);
      await nap(900, tk);
      return "ok";
    }
    case "dig": {
      await nap(300, tk);
      let best: HTMLAnchorElement | null = null, top = s.than;
      for (const a of document.querySelectorAll<HTMLAnchorElement>("main a[href]")) {
        const label = norm(a.textContent);
        if (ours(a) || !visible(a) || a.target === "_blank" || a.origin !== location.origin || !label || label.length > 40) continue;
        const has = words(label), hit = has.filter((w) => s.words.includes(w)).length;
        if (hit > top && hit === has.length) { top = hit; best = a; }
      }
      if (!best) return "ok";
      const from = location.href;
      note(`Opening ${norm(best.textContent)}`);
      save(1);
      await pointAt(best, tk); pulse(); await nap(180, tk); best.click();
      for (const end = Date.now() + 9000; location.href === from && Date.now() < end;) await nap(150, tk);
      await nap(1100, tk);
      return "ok";
    }
    case "read": {
      let list = blocks();
      for (const end = Date.now() + 5000; !list.length && Date.now() < end; list = blocks()) await nap(250, tk);
      if (!list.length) return "skip";
      for (const b of list.slice(0, s.max)) {
        note(b.text);
        state.found = [...state.found, b.text];
        await pointAt(b.el, tk);
        mark(b.el, 1500);
        await nap(reduced() ? 300 : 1250, tk);
      }
      return "ok";
    }
    case "wait": return (await waitFor(s.for, s.ms ?? 6000, tk)) ? "ok" : "skip";
    default: break;
  }
  const el = await waitFor(s.target, 6000, tk);
  if (!el) return "skip";
  await pointAt(el, tk);
  if (s.do === "hand") {
    mark(el, 6000);
    markLast("done");
    state = { ...state, phase: "hand" };
    emit(); save(); removeCursor();
    void speak(s.say);
    throw new Stopped();
  }
  if (s.do === "look") { mark(el, 1800); await nap(1100, tk); return "ok"; }
  if (s.do === "click") {
    pulse(); await nap(180, tk);
    for (let i = 0; i < 40 && (el as HTMLButtonElement).disabled; i++) await nap(200, tk);
    if ((el as HTMLButtonElement).disabled) return "skip";
    el.click();
    await nap(600, tk);
    return "ok";
  }
  if (s.do === "check") {
    const box = el as HTMLInputElement;
    pulse();
    if (box.checked !== s.on && !box.disabled) box.click();
    await nap(400, tk);
    return "ok";
  }
  if (s.do === "choose") {
    pulse(); el.focus();
    const sel = el as HTMLSelectElement;
    if (![...sel.options].some((o) => o.value === s.value)) return "skip";
    await nap(350, tk);
    setValue(sel, s.value);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    mark(el, 900);
    await nap(500, tk);
    return "ok";
  }
  if (s.do === "type") {
    pulse(); el.focus();
    const input = el as HTMLInputElement;
    if (input.type === "date" || input.type === "month" || reduced()) setValue(input, s.text);
    else {
      setValue(input, "");
      for (let i = 1; i <= s.text.length; i++) { alive(tk); setValue(input, s.text.slice(0, i)); await sleep(typing(1)); }
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await nap(300, tk);
    if (s.enter) { input.form?.requestSubmit(); await nap(500, tk); }
    return "ok";
  }
  if (s.do === "attach") {
    const input = el as HTMLInputElement;
    const res = await fetch(s.file, { cache: "no-store" });
    if (!res.ok) return "skip";
    const body = await rewrite(await res.text(), s.rewrite);
    const c = cursorEl(), chip = c.querySelector<HTMLElement>(".twd-chip")!;
    chip.textContent = s.name; chip.hidden = false;
    pulse(); await nap(700, tk);
    const dt = new DataTransfer();
    dt.items.add(new File([body], s.name, { type: s.mime }));
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await nap(500, tk);
    chip.hidden = true;
    return "ok";
  }
  return "skip";
}

function markLast(st: LogLine["state"]) {
  const i = state.log.length - 1;
  if (i >= 0 && state.log[i].state === "active") state.log[i] = { ...state.log[i], state: st };
}

async function loop(tk: number) {
  const sc = state.scenario!;
  try {
    while (state.step < sc.steps.length) {
      alive(tk);
      const s = sc.steps[state.step];
      if (!(await whenOk(s.when, tk))) { state.step += 1; save(); continue; }
      if (s.say) { markLast("done"); state.log = [...state.log, { text: s.say, state: "active" }]; emit(); save(); await nap(reduced() ? 100 : Math.min(1200, 250 + s.say.length * 18), tk); }
      let r: "ok" | "skip" = "skip";
      try { r = await perform(s, tk); } catch (e) { if (e instanceof Stopped) throw e; r = "skip"; }
      alive(tk);
      if (r === "skip" && s.say) markLast("skip");
      else if (s.say) markLast("done");
      state.step += 1; emit(); save();
    }
    markLast("done");
    // the answer is the figures it read; a page without any is answered with its lines
    const figures = state.found.filter((x) => /[:,].*\d/.test(x)), tell = (figures.length ? figures : state.found).slice(0, 4);
    const say = norm(sc.done.replace("{{found}}", tell.length ? `${tell.join(". ")}.` : "The page is open."));
    state.log = [...state.log, { text: say, state: "done" }];
    state = { ...state, phase: "done" }; emit(); save();
    void speak(say);
    setTimeout(removeCursor, 1500);
  } catch (e) {
    if (!(e instanceof Stopped)) { state = { ...state, phase: "done" }; emit(); save(); removeCursor(); }
  }
}

/** Starts a job: first it says what it understood. Its cursor comes out of the jelly on the bar. */
export async function start(ctx: TwinCtx, sc: Scenario) {
  if (!demoAllowed()) return;
  const tk = ++token;
  removeCursor();
  state = { ...empty(), phase: "run", ctx, scenario: sc, log: [{ text: sc.title, state: "active" }], origin: location.origin, cx: innerWidth / 2, cy: 58 /* out of the notch */, at: Date.now() };
  emit(); save();
  cursorEl(); pulse();
  try { await nap(1200, tk); } catch { return; }
  void loop(tk);
}

/** The person takes the page; the job waits where it is. */
export function takeOver() {
  if (state.phase !== "run") return;
  token++;
  state = { ...state, phase: "paused" };
  emit(); save(); removeCursor();
}
/** Given back: it goes on at the step it was on, or from the page that step belongs to if the person has gone elsewhere. */
export function carryOn() {
  if (!demoAllowed() || state.phase !== "paused" || !state.scenario) return;
  const tk = ++token, steps = state.scenario.steps;
  let step = state.step;
  for (let i = Math.min(step, steps.length - 1); i >= 0; i--) {
    const s = steps[i];
    if (s.do === "go") { if (i < step && s.path !== location.pathname) step = i; break; }
  }
  state = { ...state, phase: "run", step, log: state.log.map((l) => (l.state === "active" ? { ...l, state: "done" } : l)), at: Date.now() };
  emit(); save();
  cursorEl();
  void loop(tk);
}
export function close() { token++; state = empty(); emit(); save(); removeCursor(); }

/** After a page load: carry on where the last page left off (same site, same job, within ten minutes); a taken-over page stays the person's. */
export function resume(ctx: TwinCtx) {
  if (!demoAllowed() || state.phase !== "idle") return;
  let kept: (Pick<AgentState, "ctx" | "scenario" | "step" | "log" | "found" | "origin" | "cx" | "cy" | "at" | "phase">) | null = null;
  try { kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { kept = null; }
  if (!kept || !kept.scenario || kept.origin !== location.origin || Date.now() - kept.at > 10 * 60_000 || kept.ctx?.product !== ctx.product || kept.ctx.role !== ctx.role) { try { sessionStorage.removeItem(KEY); } catch { /* */ } return; }
  const tk = ++token, going = kept.phase === "run";
  state = { ...empty(), ...kept, phase: going ? "run" : "paused", at: Date.now() };
  emit();
  if (!going) return;
  cursorEl();
  void loop(tk);
}
