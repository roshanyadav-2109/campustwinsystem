// What Twin Agent makes of a request in the demo: no AI model and no key, only words matched on this device against the person's
// own menu and the few jobs it knows. It never presses the last button of something that goes to other people: it fills the form
// in and hands it over. SAME FILE in CampusTwin and every Eternity app.
import { agentScenario, type Scenario, type Step, type TwinCtx } from "./scenarios";

export type Page = { href: string; label: string };
export type Task = { label: string; scenario: Scenario };

const home = (c: TwinCtx) => (c.product === "campustwin" ? "/dashboard" : "/home");
const teacher = (c: TwinCtx) => /teacher/.test(c.role);
const family = (c: TwinCtx) => c.role === "student" || c.role === "guardian";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The first name to greet; none for a post's own sign-in (accounts@, office). */
export function firstName(c: TwinCtx): string {
  const who = c.who ?? "";
  if (!who || /@|office|account|admin|cashier|principal|cell|school|college|coordinator/i.test(who) || c.role === "office") return "";
  return who.replace(/^(mr|mrs|ms|dr|prof)\.?\s+/i, "").split(" ")[0];
}

/** The pages this person can open, read from the menu on the screen (CampusTwin hands its full menu over instead). */
export function menuPages(): Page[] {
  const seen = new Map<string, string>();
  for (const a of document.querySelectorAll<HTMLAnchorElement>("nav a[href], aside a[href]")) {
    const u = new URL(a.href, location.href), label = (a.textContent ?? "").replace(/\s+/g, " ").trim();
    if (u.origin !== location.origin || a.target === "_blank" || !label || label.length > 40 || /sign|log ?out|sandbox|^\/api/i.test(u.pathname) || seen.has(u.pathname)) continue;
    seen.set(u.pathname, label);
  }
  return [...seen].map(([href, label]) => ({ href, label }));
}

// ---------- dates in words ----------
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMS: Record<string, number> = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const DATE_WORDS = /\b(?:from |on |by |due )*(?:day after tomorrow|tomorrow|today|kal|aaj|next week|(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/gi;

function dateIn(text: string, now = new Date()): Date | null {
  const s = text.toLowerCase();
  if (/day after tomorrow/.test(s)) return plus(now, 2);
  if (/tomorrow|\bkal\b/.test(s)) return plus(now, 1);
  if (/today|\baaj\b/.test(s)) return plus(now, 0);
  if (/next week/.test(s)) return plus(now, 7);
  const day = DAYS.findIndex((d) => s.includes(d));
  if (day >= 0) return plus(now, ((day - now.getDay() + 7) % 7) || 7);
  const m = s.match(/(\d{1,2})(?:st|nd|rd|th)? (?:of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
  if (!m) return null;
  const d = new Date(now.getFullYear(), MONTHS.indexOf(m[2]), Number(m[1]));
  return d < plus(now, 0) ? new Date(d.getFullYear() + 1, d.getMonth(), d.getDate()) : d;
}
const spoken = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

// ---------- the jobs ----------
/** `title` is what it says it understood, before it starts. */
const make = (id: string, title: string, text: string, steps: Step[], done: string): Scenario => ({ id, title, spoken: text, steps, done });

function leave(text: string): Scenario {
  const from = dateIn(text) ?? plus(new Date(), 1);
  const n = text.toLowerCase().match(/\b(\d+|one|two|three|four|five|six|seven) days?\b/);
  const days = Math.min(30, n ? NUMS[n[1]] ?? Number(n[1]) : 1), to = plus(from, Math.max(0, days - 1));
  const why = (text.match(/\b(?:because of|because|due to|since|as)\s+(.+)$/i)?.[1] ?? "").replace(DATE_WORDS, "").replace(/[.\s]+$/, "").trim();
  return make("leave", "Applying for leave", text, [
    { do: "go", path: "/dashboard/leave", say: "Opening Leave" },
    { do: "type", target: { sel: "#leave-from" }, text: iso(from), say: `From ${spoken(from)}` },
    { do: "type", target: { sel: "#leave-to" }, text: iso(to), say: days > 1 ? `To ${spoken(to)}, ${days} days` : "For one day" },
    ...(why ? [{ do: "type", target: { sel: "#leave-why" }, text: cap(why), say: "Writing the reason" } as Step] : []),
    { do: "hand", target: { text: "Send request", within: "main button" }, say: why ? "Your leave is filled in. Check it, then press Send request." : "The dates are in. Write the reason, then press Send request." },
  ], "Your leave is ready to send.");
}

function homework(text: string): Scenario {
  const due = dateIn(text);
  const about = text.replace(DATE_WORDS, "").match(/\b(?:homework|assignment)\s+(?:on|about|for|of)?\s*(.+)$/i)?.[1]?.replace(/[,.\s]+$/, "").trim() ?? "";
  return make("homework", "Setting homework", text, [
    { do: "go", path: "/dashboard/homework", say: "Opening Homework" },
    { do: "click", target: { text: "Set ", within: "main button" }, say: "Starting a new one" },
    { do: "wait", for: { sel: "#hw-new-title" }, ms: 8000 },
    ...(about ? [{ do: "type", target: { sel: "#hw-new-title" }, text: cap(about), say: "Writing the title" } as Step] : []),
    ...(due ? [{ do: "type", target: { sel: "#hw-new-due" }, text: iso(due), say: `Due ${spoken(due)}` } as Step] : []),
    { do: "hand", target: { text: "Set ", within: "[role=dialog] button" }, say: about ? "It is filled in. Check the class, then press Set homework." : "Give it a title, then press Set homework." },
  ], "The homework is ready to set.");
}

function notice(text: string): Scenario {
  const body = cap(text.replace(/^.*?\b(?:notice|announcement|circular)\b\s*(?:to (?:everyone|all|students|parents|teachers))?\s*(?:that|saying|about|:)?\s*/i, "").replace(/[.\s]+$/, "").trim());
  const title = body.length <= 56 ? body : `${body.slice(0, 56).replace(/\s+\S*$/, "")}`;
  return make("notice", "Writing an announcement", text, [
    { do: "go", path: "/dashboard/announcements", say: "Opening Announcements" },
    { do: "click", target: { text: "New announcement|Post a notice", within: "main button, main a" }, say: "Starting a new announcement" },
    { do: "wait", for: { sel: "#an-t, #tn-title, #ca-t" }, ms: 8000 },
    ...(body ? [
      { do: "type", target: { sel: "#an-t, #tn-title, #ca-t" }, text: title, say: "Writing the title" } as Step,
      { do: "type", target: { sel: "#an-b, #tn-body, #ca-b" }, text: `${body}.`, say: "Writing the message" } as Step,
    ] : []),
    { do: "hand", target: { text: "Post", within: "[role=dialog] button" }, say: body ? "It is written. Choose who gets it, then press Post." : "Write your message, then press Post." },
  ], "The announcement is ready to post.");
}

const attendance = (text: string) => make("attendance", "Taking attendance", text, [
  { do: "go", path: "/dashboard/attendance", say: "Opening Attendance" },
  { do: "click", target: { text: "All present", within: "main button" }, say: "Marking everyone present" },
  { do: "hand", target: { text: "Save", within: "main button" }, say: "Everyone is marked present. Change who is away, then save." },
], "Attendance is ready to save.");

const person = (text: string, name: string) => make("find", `Looking for ${name}`, text, [
  { do: "go", path: "/dashboard/students", say: "Opening Students" },
  { do: "type", target: { sel: "main input[type=search]" }, text: name, enter: true, say: `Looking for ${name}` },
  { do: "pause", ms: 1800 },
  { do: "read", max: 2, say: "Reading what I found" },
], "{{found}}");

const open = (text: string, p: Page, max = 4) => make(`page:${p.href}`, `Opening ${p.label}`, text, [
  { do: "go", path: p.href, say: `Opening ${p.label}` },
  { do: "dig", words: words(text), than: words(p.label).filter((w) => words(text).includes(w)).length },
  { do: "read", max, say: `Reading ${p.label}` },
], "{{found}}");

const round = (text: string, c: TwinCtx, pages: Page[]) => make("round", "Showing you round", text, [
  { do: "go", path: home(c), say: "Starting at your home page" },
  { do: "read", max: 2 },
  ...pages.filter((p) => p.href !== home(c) && !/settings|talk|activity|new-request|contacts|import/.test(p.href)).slice(0, 3).flatMap((p): Step[] => [
    { do: "go", path: p.href, say: `Opening ${p.label}` }, { do: "read", max: 1 },
  ]),
], "That is your dashboard. Ask me to open or fill in any of it.");

// ---------- which page do the words mean ----------
// other words people use, Hindi ones too, for the words the menus use
const ALSO: [RegExp, string][] = [
  [/\b(hazri|present|absent|absences?)\b/g, "attendance"], [/\b(chutti|holidays?|vacations?)\b/g, "calendar"], [/\b(marks?|grades?|scores?|cgpa|gpa|sgpa)\b/g, "marks results progress"],
  [/\b(bus|route|van)\b/g, "transport"], [/\b(fee|dues?|pay|payment|unpaid)\b/g, "fees"], [/\b(books?)\b/g, "library"], [/\b(time ?table|classes|lectures?|periods?)\b/g, "schedule timetable"],
  [/\b(assignments?)\b/g, "homework"], [/\b(notices?|circulars?|announcements?)\b/g, "announcements"], [/\b(room|mess)\b/g, "hostel"], [/\b(quiz|quizzes)\b/g, "tests"],
  [/\b(salary|payslips?)\b/g, "payroll salary"], [/\b(bank statement|reconcil\w*)\b/g, "bank"], [/\b(company|companies|jobs?|drives?)\b/g, "drives companies"], [/\b(report cards?)\b/g, "report cards results"],
];
const SMALL = new Set("a an the my me i is are of to in on for and show open see check go take what how much many please can you do have give tell page all any with it this that want need".split(" "));
export const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !SMALL.has(w)).map((w) => (w.length > 4 ? w.replace(/s$/, "") : w));

function bestPage(text: string, pages: Page[]): Page | null {
  let s = text.toLowerCase();
  for (const [re, to] of ALSO) s = s.replace(re, (x) => `${x} ${to}`);
  const want = new Set(words(s));
  let best: Page | null = null, top = 0;
  for (const p of pages) {
    const has = words(p.label);
    const hit = has.filter((w) => want.has(w)).length;
    if (!hit) continue;
    const score = hit + hit / has.length;
    if (score > top) { top = score; best = p; }
  }
  return best;
}

function one(text: string, c: TwinCtx, pages: Page[]): Scenario | null {
  const s = text.toLowerCase(), has = (h: string) => pages.some((p) => p.href === h), sc = agentScenario(c);
  if (sc) {
    const hit = sc.id === "ct-office" ? /admission sheet|import|\b(add|bring in)\b.*students?/.test(s)
      : sc.id === "fin-bank" ? /bank statement|import|match/.test(s) : /punch|run (the )?(payroll|salary)|payroll for/.test(s);
    if (hit) return { ...sc, spoken: text };
  }
  if (/\b(round|around|tour|everything|demo)\b/.test(s)) return round(text, c, pages);
  if (c.product === "campustwin") {
    if (family(c) && has("/dashboard/leave") && /\b(leave|absent|chutti|away)\b/.test(s) && /\b(apply|take|want|need|request|chahiye|tomorrow|today|because|day|days)\b/.test(s)) return leave(text);
    if (teacher(c) && has("/dashboard/homework") && /\b(set|give|new|add|create|assign)\b.*\b(homework|assignment)\b/.test(s)) return homework(text);
    if (!family(c) && has("/dashboard/announcements") && /\b(post|write|send|new|create|make)\b.*\b(notice|announcement|circular)\b/.test(s)) return notice(text);
    if (teacher(c) && has("/dashboard/attendance") && /\b(take|mark|fill|lagao)\b.*\b(attendance|present|hazri)\b/.test(s)) return attendance(text);
    const who = has("/dashboard/students") ? text.match(/\b(?:find|search(?: for)?|look up|look for)\s+(?:the\s+)?(?:student\s+)?(.+?)[.?!]*$/i)?.[1] : null;
    if (who && !bestPage(who, pages)) return person(text, who);
  }
  const start = { href: home(c), label: "your home page" };
  if (/\b(my day|attention|summary|overview|happening|home page)\b/.test(s)) return open(text, start);
  const p = bestPage(text, pages);
  // "what is pending" is the home page; "fees pending" is the fees page
  return p ? open(text, p) : /\b(to ?do|pending|waiting|new|today|home)\b/.test(s) ? open(text, start) : null;
}

/** A request in the person's own words; several joined by "and" or "then" are done one after the other. */
export function understand(text: string, c: TwinCtx, pages: Page[]): Scenario | null {
  const said = text.replace(/\s+/g, " ").trim();
  if (!said) return null;
  const parts = said.split(/\s*(?:,|\band then\b|\bthen\b|\band\b|\bafter that\b)\s+/i).filter(Boolean);
  const whole = one(said, c, pages);
  if (parts.length < 2 || (whole && !whole.id.startsWith("page:"))) return whole;
  const each = parts.map((p) => one(p, c, pages));
  const jobs = each.filter((x): x is Scenario => !!x);
  // every part must be understood, and only the last may end in the person's hands
  if (jobs.length !== parts.length || jobs.slice(0, -1).some((j) => j.steps.some((x) => x.do === "hand"))) return whole;
  return make("many", `${jobs.length} jobs, one after the other`, said, jobs.flatMap((j) => j.steps.map((x): Step => (x.do === "read" ? { ...x, max: 2 } : x))), jobs.at(-1)!.done);
}

/** What it offers this person: only jobs that work with the pages they have. */
export function tasksFor(c: TwinCtx, pages: Page[]): Task[] {
  const say: string[] = [];
  if (c.product === "campustwin") {
    if (c.role === "student") say.push("Apply for leave tomorrow because I have a fever");
    if (c.role === "guardian") say.push("Apply for leave tomorrow because of a family wedding");
    if (teacher(c)) say.push("Set homework on fractions, due Friday", "Take attendance");
    if (!family(c) && !teacher(c)) say.push("Post a notice that the library stays open till 8 pm this week");
  }
  if (family(c)) say.push("Show my fees and then my attendance");
  say.push("What needs my attention today?", "Take me round my dashboard");
  const sc = c.real ? null : agentScenario(c), out: Task[] = sc ? [{ label: sc.spoken, scenario: sc }] : [];
  for (const x of say) {
    const s = understand(x, c, pages);
    // a suggestion that did not turn into the job it names is not offered
    if (s && !(/leave|homework|notice|Take attendance/.test(x) && s.id.startsWith("page:"))) out.push({ label: x, scenario: s });
  }
  return out.slice(0, 4);
}
