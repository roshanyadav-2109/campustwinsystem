// Twin Agent step-runner (investor demo, demo builds only). SAME FILE in CampusTwin and every Eternity app. It drives the real
// page like a person would: a blue cursor moves, fields are typed at human speed, options picked, a bundled sample file
// attached, buttons pressed. Progress is kept in sessionStorage so a full page load resumes at the next step. A step whose
// target does not appear in time is narrated and skipped, never stalled. Stop always cancels and hands control back.
import { agentScenario, type Scenario, type Step, type Target, type TwinCtx, type When } from "./scenarios";

export type LogLine = { text: string; state: "active" | "done" | "skip" };
export type AgentState = {
  phase: "idle" | "voice" | "run" | "done" | "stopped";
  ctx: TwinCtx | null;
  scenario: Scenario | null;
  step: number;
  log: LogLine[];
  origin: string;
  cx: number;
  cy: number;
  at: number;
};

const KEY = "twd-agent-v1";
const empty = (): AgentState => ({ phase: "idle", ctx: null, scenario: null, step: 0, log: [], origin: "", cx: -1, cy: -1, at: 0 });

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

function save() {
  try {
    if (state.phase === "run" || state.phase === "voice") {
      sessionStorage.setItem(KEY, JSON.stringify({ ctx: state.ctx, step: state.step, log: state.log, origin: state.origin, cx: state.cx, cy: state.cy, at: Date.now(), phase: state.phase }));
    } else sessionStorage.removeItem(KEY);
  } catch { /* storage off */ }
}

export const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class Stopped extends Error {}
function alive(t: number) { if (t !== token || state.phase === "stopped" || state.phase === "idle") throw new Stopped(); }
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
    const want = t.text.toLowerCase();
    list = list.filter((e) => norm(e.textContent).toLowerCase().startsWith(want) || norm(e.textContent).toLowerCase().includes(want));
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
const CURSOR_SVG = `<svg width="30" height="40" viewBox="0 0 26 36" aria-hidden="true"><path d="M2 2 L2 28 L8.6 22 L13 32.4 L17.6 30.4 L13.3 20.4 L22.4 20.4 Z" fill="#2f7de1" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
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

async function perform(s: Step, tk: number): Promise<"ok" | "skip"> {
  const typing = (n: number) => (reduced() ? 0 : 35 + Math.random() * 45) * (n > 0 ? 1 : 0);
  switch (s.do) {
    case "say": await nap(700, tk); return "ok";
    case "pause": await nap(s.ms, tk); return "ok";
    case "go": {
      if (!s.path.startsWith("/") || s.path.startsWith("//")) return "skip"; // same site only
      if (location.pathname === s.path) { await nap(400, tk); return "ok"; }
      // done before leaving: the next page resumes at the following step
      state.step += 1; markLast("done"); save();
      await nap(500, tk);
      location.assign(s.path);
      await new Promise(() => { /* the page is going away */ });
      return "ok";
    }
    case "wait": return (await waitFor(s.for, s.ms ?? 6000, tk)) ? "ok" : "skip";
    default: break;
  }
  const el = await waitFor(s.target, 6000, tk);
  if (!el) return "skip";
  await pointAt(el, tk);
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
    state.log = [...state.log, { text: sc.done, state: "done" }];
    state.phase = "done"; emit(); save();
    setTimeout(removeCursor, 1500);
  } catch (e) {
    if (!(e instanceof Stopped)) { state.phase = "done"; emit(); save(); }
  }
}

/** Play: the voice moment first (the UI shows it while phase is "voice"), then the steps. */
export async function start(ctx: TwinCtx) {
  if (!demoAllowed()) return;
  const sc = agentScenario(ctx);
  if (!sc) return;
  const tk = ++token;
  state = { ...empty(), phase: "voice", ctx, scenario: sc, origin: location.origin, cx: innerWidth * 0.6, cy: innerHeight * 0.55, at: Date.now() };
  emit(); save();
  const words = sc.spoken.split(" ").length;
  try { await nap(reduced() ? 900 : 900 + words * 260 + 900, tk); } catch { return; }
  state.phase = "run"; emit(); save();
  cursorEl();
  void loop(tk);
}

export function stop() {
  token++;
  state = { ...state, phase: "stopped" };
  emit(); save();
  removeCursor();
}
/** After Stop: takes up the work at the step it was on. */
export function carryOn() {
  if (!demoAllowed() || state.phase !== "stopped" || !state.scenario) return;
  const tk = ++token;
  state = { ...state, phase: "run", log: state.log.map((l) => (l.state === "active" ? { ...l, state: "done" } : l)), at: Date.now() };
  emit(); save();
  cursorEl();
  void loop(tk);
}
export function close() { token++; state = empty(); emit(); save(); removeCursor(); }

/** After a page load: carry on where the last page left off (same site, same task, within ten minutes). */
export function resume(ctx: TwinCtx) {
  if (!demoAllowed() || state.phase === "run" || state.phase === "voice") return;
  let saved: { ctx: TwinCtx; step: number; log: LogLine[]; origin: string; cx: number; cy: number; at: number; phase: string } | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { saved = null; }
  if (!saved || saved.origin !== location.origin || Date.now() - saved.at > 10 * 60_000 || saved.ctx?.product !== ctx.product) { try { sessionStorage.removeItem(KEY); } catch { /* */ } return; }
  const sc = agentScenario(saved.ctx);
  if (!sc) return;
  const tk = ++token;
  state = { phase: "run", ctx: saved.ctx, scenario: sc, step: saved.step, log: saved.log, origin: saved.origin, cx: saved.cx, cy: saved.cy, at: Date.now() };
  emit();
  cursorEl();
  void loop(tk);
}
