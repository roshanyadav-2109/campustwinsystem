// CampusTwin shared parts (desktop), one place for every area. Rules: docs/design/campustwin/visual-language.md
// ("Decisions: Semrush cards" and "Meaningful marks"). Styles: src/ui/ct.css. Server and client safe.
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "@/components/console/icons";
import { FilterSelect, FilterDay } from "./filter-menu";
import { FaceZoom } from "./face-zoom";
// Report charts (AreaTrend, Columns, BarList, Donut, StackBar) live in their own file; import them from here.
export * from "./charts";

// ------------------------------------------------------------------ colour
export type Tone = "blue" | "violet" | "teal" | "sky" | "slate" | "ok";
// Category palette, in order, for parts of a whole (dots in legends and tables use the same order).
export const CAT = ["var(--ct-c1)", "var(--ct-c2)", "var(--ct-c3)", "var(--ct-c4)", "var(--ct-c5)", "var(--ct-c6)", "var(--ct-c7)", "var(--ct-c8)", "var(--ct-c9)", "var(--ct-c10)"] as const;
// Each area has one accent, used for its icon tile, section tag, tracks and empty-state art.
const AREA_TONE: Partial<Record<IconName, Tone>> = {
  fees: "teal", attendance: "blue", admissions: "violet", enquiry: "violet", students: "sky", staff: "slate", guardians: "sky",
  transport: "slate", announcements: "violet", calendar: "blue", exams: "blue", classes: "sky", institution: "slate", pulse: "blue",
  visitor: "violet", idcard: "sky", library: "teal", team: "slate",
};
export const toneOf = (icon?: IconName, tone?: Tone): Tone => tone ?? (icon ? AREA_TONE[icon] : undefined) ?? "blue";

export const fmtNum = (n: number) => Number(n).toLocaleString("en-IN");
export const fmtPct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
export const inr = (n: number) => `₹${Math.round(Number(n)).toLocaleString("en-IN")}`;

// ------------------------------------------------------------------ card
// White card, measured from Semrush report cards: a 44px head (16/700 title, optional count, quiet meta,
// actions on the right) over a faint rule, and a 20px body. A card that opens a page gets a link in the head,
// right side, ONLY when `more` is passed with `href` (no default "View details", no button at the foot).
// With `href` and no `more`, the title itself is the link (owner, 4 Dec: no "View ›" words).
// No icon tiles in the head (Semrush has none); `icon` only picks the area tone for charts.
export function Card({ icon, tone, title, count, meta, right, href, more, id, flush, tab, className = "", children }: {
  icon?: IconName; tone?: Tone; title?: React.ReactNode; count?: React.ReactNode; meta?: React.ReactNode;
  right?: React.ReactNode; href?: string; more?: string; id?: string; flush?: boolean; className?: string; children?: React.ReactNode;
  tab?: boolean; // the title as a tab on the card's top-left corner (owner, 5 Dec, as Semrush's "SEO")
}) {
  const t = toneOf(icon, tone);
  const link = href && more ? href : null;
  return (
    <section id={id} className={`ct-card t-${t} flex flex-col${tab ? " has-tab" : ""} ${className}`}>
      {tab && title && <h2 className="ct-card-tab">{title}</h2>}
      {((title && !tab) || meta || right || link) && (
        <div className="ct-card-head flex-wrap">
          {((title && !tab) || meta) && <div className="min-w-0">{title && !tab && <h2>{href && !more ? <Link prefetch={false} href={href} className="ct-title-link">{title}</Link> : title}</h2>}{meta && <div className="ct-meta mt-0.5">{meta}</div>}</div>}{/* owner, 4 Dec: nothing beside a title (no counts, no notes); a note goes under it */ void count}
          {(right || link) && (
            <div className="ml-auto flex flex-wrap items-center gap-3">
              {right}
              {link && <Link prefetch={false} href={link} className="ct-more ml-0!">{more}<span aria-hidden>›</span></Link>}
            </div>
          )}
        </div>
      )}
      <div className={`ct-card-body ${flush ? "p-0!" : ""}`}>{children}</div>
    </section>
  );
}

// Sections side by side inside one card, split by faint vertical rules (Semrush Market Summary).
// Use with <Card flush>. Each Part has a 16px medium title and its own 20px padding.
export function Parts({ cols, children }: { cols: 2 | 3 | 4; children: React.ReactNode }) {
  const c = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" }[cols];
  return <div className={`grid divide-y divide-[var(--ct-line)] lg:divide-x lg:divide-y-0 ${c}`}>{children}</div>;
}
export function Part({ title, right, className = "", children }: { title?: React.ReactNode; right?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 p-5 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center gap-3">
          {title && <h3 className="text-[16px] font-medium leading-6 text-[var(--ct-text)]">{title}</h3>}
          {right && <div className="ml-auto">{right}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

// Page title row, as Semrush: 20/600 title with a quiet note on the SAME line (no second line), actions on the right.
export function PageHead({ title, sub, back, children }: { title: string; sub?: React.ReactNode; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-col">
        {back && (
          <Link prefetch={false} href={back.href} className="ct-more ml-[-6px]! self-center pl-1">
            <Icon name="chevron-left" size={14} />{back.label}
          </Link>
        )}
        <h1 className="ct-h1">{title}</h1>
        {/* owner, 5 Dec: no explanation text under titles; only status chips (View only, Holiday) may show here */}
        {sub && typeof sub !== "string" && <div className="mt-1 flex items-center gap-2 text-[13px] text-[var(--ct-muted)]">{sub}</div>}{/* owner, 4 Dec: nothing beside a title; notes go under it */}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

// ------------------------------------------------------------------ figures
// A small (?) with the explanation on hover, beside a figure's label.
export function Info({ text }: { text: string }) {
  return (
    <span className="ct-info inline-flex" title={text} aria-label={text} role="img">
      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <circle cx="10" cy="10" r="7.25" /><path d="M8 8.1C8.2 7 9 6.4 10 6.4C11.2 6.4 12 7.1 12 8.1C12 9.4 10.2 9.6 10.2 11.1" /><path d="M10.2 13.4V13.7" strokeLinecap="square" />
      </svg>
    </span>
  );
}

// Change vs the last period: arrow + %, green when it is better, burnt orange when worse (never crimson).
export function Delta({ pct, upIsGood = true }: { pct: number | null; upIsGood?: boolean }) {
  if (pct === null || !Number.isFinite(pct)) return null;
  const good = pct === 0 ? "flat" : (pct > 0) === upIsGood ? "good" : "bad";
  return (
    <span className={`ct-delta ${good}`}>
      {/* a small solid triangle, not an arrow (owner, 6 Dec) */}
      {pct !== 0 && <svg width="8" height="8" viewBox="0 0 10 10" aria-hidden><path d={pct > 0 ? "M5 1.5L9.5 8.5H0.5Z" : "M5 8.5L0.5 1.5H9.5Z"} fill="currentColor" /></svg>}{Math.abs(pct)}%
    </span>
  );
}

// One figure: label (+ info) above, value (blue when it opens a page), an inline delta, a mark or a note.
// The NAME is black and regular; the VALUE is bold and coloured by meaning: blue when it opens a page,
// green for money in / good, burnt orange for due and overdue / bad, ink when neutral.
export type Kind = "link" | "in" | "due" | "bad" | "neutral";
export function Metric({ label, info, value, zero, href, kind, delta, upIsGood, mark, note, size = 24 }: {
  label: string; info?: string; value: React.ReactNode; zero?: boolean; href?: string; kind?: Kind; delta?: number | null; upIsGood?: boolean;
  mark?: React.ReactNode; note?: React.ReactNode; size?: number;
}) {
  const k = kind ?? (href ? "link" : "neutral");
  const cls = `ct-fig${zero ? " is-zero" : k === "link" ? " ct-fig-link" : k === "in" ? " v-in" : k === "due" ? " v-due" : k === "bad" ? " v-bad" : ""}`;
  return (
    <div className="min-w-0">
      <div className="ct-mlabel">{label}{info && <Info text={info} />}</div>
      <div className="mt-2 flex items-center gap-2">
        {mark}
        {isNA(value) ? <NA size={size} /> : href ? <Link prefetch={false} href={href} className={cls} style={{ fontSize: size }}>{value}</Link>
          : <span className={cls} style={{ fontSize: size }}>{value}</span>}
        {delta != null && <Delta pct={delta} upIsGood={upIsGood} />}
      </div>
      {note && <div className="ct-meta mt-1.5">{note}</div>}
    </div>
  );
}

// An empty state with an illustration (public/illustrations): the picture, one line, an optional note.
export function EmptyArt({ art, title, note }: { art: string; title: string; note?: string }) {
  return (
    <div className="ct-empty-art">
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG illustration */}
      <img src={`/illustrations/${art}.svg`} alt="" width={240} height={180} />
      <div className="mt-1 text-[15px] font-semibold text-[var(--ct-text)]">{title}</div>
      {note && <div className="mt-1 text-[13px] text-[var(--ct-muted)]">{note}</div>}
    </div>
  );
}

// Not available (owner, 5 Dec, as Semrush): a grey "n/a" instead of 0, "—" or "None yet" when there is no figure.
const NA_TEXT = new Set(["", "—", "–", "-", "None yet", "n/a", "N/A"]);
export const isNA = (v: React.ReactNode) => v == null || v === false || (typeof v === "string" && NA_TEXT.has(v.trim()));
export function NA({ size = 24 }: { size?: number }) {
  return <span className="ct-na" style={{ fontSize: Math.max(14, Math.round(size * 0.75)) }} title="Not available yet">n/a</span>;
}

// A figure, faint when it is zero.
// A figure, faint when it is zero, otherwise coloured by meaning (kind), with an optional ₹ chip in front.
export function Fig({ value, text, size = 24, kind = "neutral", money, className = "" }: {
  value: number; text: string; size?: number; kind?: Kind; money?: "in" | "billed" | "due" | "overdue"; className?: string;
}) {
  const k = kind === "link" ? " ct-fig-link" : kind === "in" ? " v-in" : kind === "due" ? " v-due" : kind === "bad" ? " v-bad" : "";
  const fig = <span className={`ct-fig${value ? k : " is-zero"} ${className}`} style={{ fontSize: size }}>{text}</span>;
  void money; return fig;
}

// A soft quality word beside a score ("Good", "Low"). Tone follows meaning, never decoration.
export function Badge({ tone = "slate", children }: { tone?: Tone | "warn" | "bad"; children: React.ReactNode }) {
  const map: Record<string, [string, string]> = {
    ok: ["var(--ct-ok-soft)", "var(--ct-ok)"], warn: ["var(--ct-paper)", "var(--ct-warn)"], bad: ["var(--ct-bad-soft)", "var(--ct-bad)"],
  };
  const [bg, fg] = map[tone] ?? ["var(--tone-soft)", "var(--tone-ink)"];
  return <span className={`t-${tone} inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-semibold`} style={{ background: bg, color: fg }}>{children}</span>;
}

// ------------------------------------------------------------------ small charts
// Parts of a whole: one split bar in the category palette and a legend of round dots with values.
export function Split({ parts, label, legend = true }: { parts: { key: string; label: string; value: number; text: string; color: string }[]; label: string; legend?: boolean }) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0);
  return (
    <div>
      <div className="ct-split" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.text}`).join(", ")}`}>
        {total > 0 && parts.map((p, i) => p.value > 0 && (
          <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color, animationDelay: `${i * 60}ms` }} />
        ))}
      </div>
      {legend && (
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {parts.map((p) => (
            <span key={p.key} className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ct-text-2)]"><i className="ct-dot" style={{ background: p.color }} />{p.label} <span className="font-semibold tabular-nums text-[var(--ct-text)]">{p.text}</span></span>
          ))}
        </div>
      )}
    </div>
  );
}

// Progress to a total. Give either pct, or done + total. Area tone fill, green when complete.
export function Track({ pct, done, total, className = "" }: { pct?: number; done?: number; total?: number; className?: string }) {
  const p = pct ?? (total && total > 0 ? ((done ?? 0) / total) * 100 : 0);
  const w = Math.max(0, Math.min(100, p));
  return <div className={`ct-track${w >= 100 ? " is-done" : ""} ${className}`}><i style={{ width: `${w}%` }} /></div>;
}

// Inline bar for a table cell (share of the biggest row).
export function MiniBar({ pct }: { pct: number }) {
  return <span className="ct-minibar" aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></span>;
}

// A share of a whole as a small ring (Traffic share 19%).
export function Ring({ pct, size = 22, stroke = 4, label }: { pct: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <svg className="ct-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? `${Math.round(p)}%`}>
      <circle className="bg" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
      <circle className="fg" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} />
    </svg>
  );
}

// A score out of 100 as a half-circle gauge (attendance %, fees collected %). Colour by meaning at the edges.
export function Gauge({ pct, size = 44, label, good = 90, low = 75 }: { pct: number; size?: number; label?: string; good?: number; low?: number }) {
  const p = Math.max(0, Math.min(100, pct)), sw = Math.max(4, Math.round(size / 9)), r = (size - sw) / 2, cx = size / 2, cy = size / 2;
  const len = Math.PI * r;
  const color = p >= good ? "var(--ct-ok)" : p < low && p > 0 ? "var(--ct-bad)" : "var(--tone, var(--ct-c1))";
  const d = `M ${sw / 2} ${cy} A ${r} ${r} 0 0 1 ${size - sw / 2} ${cy}`;
  return (
    <svg width={size} height={size / 2 + sw / 2} viewBox={`0 0 ${size} ${size / 2 + sw / 2}`} role="img" aria-label={label ?? `${Math.round(p)} out of 100`} className="shrink-0">
      <path d={d} fill="none" stroke="#e9ecf5" strokeWidth={sw} strokeLinecap="round" />
      <path d={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - p / 100)}
        style={{ transition: "stroke-dashoffset 600ms cubic-bezier(.2,.7,.2,1)" }} />
      <circle cx={cx} cy={cy} r="0" />
    </svg>
  );
}

// ------------------------------------------------------------------ meaningful marks
// ₹ chip beside money (snippet art only): green = money in, neutral = billed, burnt orange text = due / overdue.
function MoneyArt({ kind = "billed", size = 22, symbol = "₹" }: { kind?: "in" | "billed" | "due" | "overdue"; size?: number; symbol?: string }) {
  const c = { in: ["var(--ct-ok-soft)", "var(--ct-ok)"], billed: ["#eef0f4", "#4b5263"], due: ["var(--ct-paper)", "var(--ct-warn)"], overdue: ["var(--ct-bad-soft)", "var(--ct-bad)"] }[kind];
  return <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-[6px] font-semibold" style={{ width: size, height: size, background: c[0], color: c[1], fontSize: Math.round(size * 0.6) }}>{symbol}</span>;
}

// Where a message or enquiry came from or went: WhatsApp, SMS, email, phone, walk-in, website, app, referral.
// Neutral glyphs in our icon spec, tinted by channel.
const CHANNEL: Record<string, { d: string[]; tone: Tone }> = {
  whatsapp: { tone: "ok", d: ["M4 16.25L5 13.1C4.35 12.15 4 11.1 4 10C4 6.7 6.7 4 10 4C13.3 4 16 6.7 16 10C16 13.3 13.3 16 10 16C8.9 16 7.85 15.65 6.9 15.05L4 16.25Z", "M8 8.25C8.25 9.75 9.25 11 11.5 12"] },
  sms: { tone: "blue", d: ["M3 4.5H17V13.5H8L5 16V13.5H3V4.5Z", "M6.5 8.5H6.75M9.9 8.5H10.15M13.25 8.5H13.5"] },
  email: { tone: "sky", d: ["M3 5H17V15H3V5Z", "M3 5.5L10 11L17 5.5"] },
  phone: { tone: "teal", d: ["M5 3.5H8L9.25 7L7.5 8.25C8.25 9.9 10.1 11.75 11.75 12.5L13 10.75L16.5 12V15C16.5 15.85 15.85 16.5 15 16.5C8.9 16.25 3.75 11.1 3.5 5C3.5 4.15 4.15 3.5 5 3.5Z"] },
  walkin: { tone: "violet", d: ["M11 3H16.25V17H11", "M3 10H11.5", "M8.5 7L11.5 10L8.5 13"] },
  website: { tone: "blue", d: ["M17 10C17 13.866 13.866 17 10 17C6.13401 17 3 13.866 3 10C3 6.13401 6.13401 3 10 3C13.866 3 17 6.13401 17 10Z", "M3 10H17", "M10 3C8.25 5 7.5 7.4 7.5 10C7.5 12.6 8.25 15 10 17C11.75 15 12.5 12.6 12.5 10C12.5 7.4 11.75 5 10 3Z"] },
  referral: { tone: "slate", d: ["M7.5 9C8.88 9 10 7.88 10 6.5C10 5.12 8.88 4 7.5 4C6.12 4 5 5.12 5 6.5C5 7.88 6.12 9 7.5 9Z", "M3 16C3 13.5 5 11.75 7.5 11.75C10 11.75 12 13.5 12 16", "M14.5 8V13M12 10.5H17"] },
  app: { tone: "violet", d: ["M6 2.75H14V17.25H6V2.75Z", "M9.25 14.75H10.75"] },
};
CHANNEL.online = CHANNEL.website;
CHANNEL.call = CHANNEL.phone;
function ChannelArt({ channel, size = 22 }: { channel: string | null | undefined; size?: number }) {
  const key = (channel ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const hit = CHANNEL[key] ?? CHANNEL[Object.keys(CHANNEL).find((k) => key.includes(k) || (k === "walkin" && key.includes("walk")) || (k === "phone" && key.includes("call")) || (k === "website" && key.includes("web")) || (k === "email" && key.includes("mail"))) ?? ""];
  const ch = hit ?? { tone: "slate" as Tone, d: ["M10 3V17M3 10H17"] };
  return (
    <span aria-hidden className={`t-${ch.tone} inline-flex shrink-0 items-center justify-center rounded-[6px]`} style={{ width: size, height: size, background: "var(--tone-soft)", color: "var(--tone-ink)" }}>
      <svg width={Math.round(size * 0.68)} height={Math.round(size * 0.68)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter">
        {ch.d.map((d, i) => <path key={i} d={d} />)}
      </svg>
    </span>
  );
}

// ------------------------------------------------------------------ people
// Photo or initials in a softly rounded square; initials get a calm tint picked from the name.
export function Face({ name, photo, size = 32 }: { name: string; photo?: string | null; size?: number }) {
  // small faces (in lists, threads, tags, stacks) are circles; bigger profile and ID photos stay square (owner, 5 Dec)
  if (size <= 32) return <span className="ct-face-sm">{faceOf(name, photo, size)}</span>;
  return faceOf(name, photo, size);
}
function faceOf(name: string, photo: string | null | undefined, size: number) {
  if (photo) return <FaceZoom src={photo} name={name} size={size} />; // click for a big view
  // FOR NOW (owner, 4 Dec): every student or person without a photo shows the owner's sample photo.
  // Set DEMO_PHOTO to null to go back to the drawn portraits (and remove before go-live).
  if (DEMO_PHOTO) return <FaceZoom src={DEMO_PHOTO} name={name} size={size} />;
  return <Portrait name={name} size={size} />;
}
const DEMO_PHOTO: string | null = "/demo/student-photo.webp";

// No photo yet: an illustrated portrait drawn in code (owner, 4 Dec: show an image, not initials). Not a real person;
// picked from the name so the same student always gets the same one. A real uploaded photo replaces it.
const SKIN = ["#f1c7a5", "#e0ac84", "#c98e66", "#a86f4c", "#8a5638", "#f5d6bf"];
const HAIR = ["#1f1a17", "#2e221b", "#4a3326", "#6b4a32", "#131313", "#3a2a20"];
const BACK = ["#e4ecea", "#dff5ee", "#eceeed", "#fde9dc", "#e6eef7", "#eef0f1"]; // no lavender
function Portrait({ name, size }: { name: string; size: number }) {
  let h = 2166136261; for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const pick = <T,>(a: T[], k: number) => a[(h >>> k) % a.length];
  const skin = pick(SKIN, 0), hair = pick(HAIR, 5), back = pick(BACK, 10), style = [0, 1, 3][(h >>> 15) % 3], shirt = CAT[(h >>> 20) % 4]; // short hair only: the name does not tell us gender
  return (
    <span role="img" aria-label={`${name}, no photo yet`} className="ct-face" style={{ width: size, height: size, background: back }}>
      <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path d="M6 40C6 32 12.5 28 20 28C27.5 28 34 32 34 40Z" fill={shirt} opacity="0.85" />
        <rect x="17" y="23" width="6" height="6" rx="2" fill={skin} />
        {style === 2 && <path d="M10.5 17C10.5 9 14.5 6 20 6C25.5 6 29.5 9 29.5 17V27C27 25 26.5 22 26.5 20H13.5C13.5 22 13 25 10.5 27Z" fill={hair} />}
        <ellipse cx="20" cy="17.5" rx="7" ry="8" fill={skin} />
        {style === 0 && <path d="M12.6 16C12.6 10.5 15.8 8.2 20 8.2C24.2 8.2 27.4 10.5 27.4 16C26 13.6 23.5 12.6 20 12.6C16.5 12.6 14 13.6 12.6 16Z" fill={hair} />}
        {style === 1 && <path d="M12.4 17C12 11 15.4 8 20 8C24.6 8 28 11 27.6 17C26.6 14 24.8 12.8 22.4 12.4C20 12 17 13 15 12.4C13.8 13.6 13 15.2 12.4 17Z" fill={hair} />}
        {style === 2 && <path d="M12.8 16C13 11 16 8.6 20 8.6C24 8.6 27 11 27.2 16C25 13.4 22.5 12.4 20 12.4C17.5 12.4 15 13.4 12.8 16Z" fill={hair} />}
        {style === 3 && <path d="M12.5 15.5C12.5 10.4 15.8 8 20 8C24.2 8 27.5 10.4 27.5 15.5L26 14.2C24.5 12.2 22.4 11.6 20 11.6C17.6 11.6 15.5 12.2 14 14.2Z" fill={hair} />}
        <circle cx="17.2" cy="18" r="0.9" fill="#2b2b2b" /><circle cx="22.8" cy="18" r="0.9" fill="#2b2b2b" />
        <path d="M18 21.6C19.2 22.5 20.8 22.5 22 21.6" stroke="#8a4b3a" strokeWidth="0.9" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}

// ------------------------------------------------------------------ states
// Product-snippet art (instead of drawings): two or three tiny cards built from our own parts, overlapping
// with small offsets on a soft tinted shape. Decorative only (aria-hidden); sample figures, never real data.
function Mini({ className = "", style, children }: { className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  return <div className={`ct-mini ${className}`} style={style}>{children}</div>;
}
function MiniCols({ n = 9, hi = 6 }: { n?: number; hi?: number }) {
  const h = [40, 62, 48, 70, 55, 82, 64, 90, 76, 58];
  return <div className="flex h-7 items-end gap-[3px]">{h.slice(0, n).map((v, i) => <i key={i} className="block w-[5px] rounded-t-[2px]" style={{ height: `${v}%`, background: i === hi ? "var(--tone)" : "var(--tone-soft2, #c4cffd)" }} />)}</div>;
}
export function SnippetArt({ kind }: { kind?: IconName }) {
  const k = kind === "enquiry" ? "admissions" : kind;
  const body = (() => {
    switch (k) {
      case "fees": return (<>
        <Mini className="left-0 top-2 w-[132px]"><div className="flex items-center gap-1.5"><MoneyArt kind="in" size={16} /><span className="text-[10px] text-[var(--ct-muted)]">Receipt</span></div>
          <div className="mt-1 text-[15px] font-semibold text-[var(--ct-ok)]">₹12,400</div><span className="mt-1 inline-flex rounded-[4px] bg-[var(--ct-ok-soft)] px-1.5 text-[9.5px] font-semibold text-[var(--ct-ok)]">Paid</span></Mini>
        <Mini className="right-0 top-10 w-[124px]"><div className="text-[10px] text-[var(--ct-muted)]">This month</div><div className="mb-1 flex items-baseline gap-1"><span className="text-[13px] font-semibold text-[var(--ct-link)]">₹2.3L</span><span className="text-[9.5px] font-semibold text-[var(--ct-ok)]">+12%</span></div><MiniCols /></Mini>
      </>);
      case "attendance": return (<>
        <Mini className="left-0 top-3 w-[118px]"><div className="text-[10px] text-[var(--ct-muted)]">Present today</div><div className="mt-1 flex items-end gap-1.5"><Gauge pct={92} size={40} /><span className="text-[14px] font-semibold text-[var(--ct-ok)]">92%</span></div></Mini>
        <Mini className="right-0 top-11 w-[128px]"><div className="text-[10px] text-[var(--ct-muted)]">Class VIII-A</div><div className="mt-1.5 flex gap-[3px]">{Array.from({ length: 10 }, (_, i) => <i key={i} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: i === 6 ? "var(--ct-bad)" : "var(--tone)" }} />)}</div><div className="mt-1 text-[9.5px] font-semibold text-[var(--ct-link)]">36 of 39</div></Mini>
      </>);
      case "admissions": return (<>
        <Mini className="left-0 top-2 w-[136px]"><div className="text-[10px] text-[var(--ct-muted)]">Enquiries</div><div className="mt-0.5 text-[14px] font-semibold text-[var(--ct-link)]">48</div>
          <div className="mt-1.5 flex h-1.5 gap-[2px] overflow-hidden rounded-[2px]">{[40, 25, 20, 15].map((w, i) => <i key={i} style={{ width: `${w}%`, background: CAT[i] }} />)}</div></Mini>
        <Mini className="right-0 top-12 w-[116px]"><div className="flex items-center gap-1.5"><ChannelArt channel="phone" size={16} /><span className="text-[10px] font-semibold">Call back</span></div><span className="mt-1 inline-flex rounded-[4px] bg-[var(--ct-paper)] px-1.5 text-[9.5px] font-semibold text-[var(--ct-warn)]">Today</span></Mini>
      </>);
      case "students": case "idcard": case "guardians": return (<>
        <Mini className="left-0 top-3 w-[128px]"><div className="text-[10px] text-[var(--ct-muted)]">Students</div><div className="mt-0.5 text-[14px] font-semibold text-[var(--ct-link)]">1,799</div><div className="mt-1 flex gap-1">{["AB", "RK", "SP"].map((n) => <Face key={n} name={n} size={16} />)}</div></Mini>
        <Mini className="right-0 top-11 w-[110px]"><div className="text-[10px] text-[var(--ct-muted)]">Photos</div><div className="mt-1 flex items-center gap-1.5"><Ring pct={72} size={20} stroke={3} /><span className="text-[12px] font-semibold text-[var(--ct-link)]">72%</span></div></Mini>
      </>);
      case "calendar": case "announcements": return (<>
        <Mini className="left-0 top-2 w-[120px]"><div className="flex items-center gap-2"><span className="flex h-7 w-7 flex-col items-center justify-center rounded-[6px] leading-none" style={{ background: "var(--tone-soft)" }}><span className="text-[7.5px] font-semibold" style={{ color: "var(--tone-ink)" }}>DEC</span><span className="text-[11px] font-semibold">20</span></span><span className="text-[10px] font-semibold">Sports Day</span></div></Mini>
        <Mini className="right-0 top-11 w-[124px]"><div className="flex items-center gap-1.5"><ChannelArt channel="sms" size={16} /><span className="text-[10px] font-semibold">Sent to parents</span></div><div className="mt-1 text-[12px] font-semibold text-[var(--ct-link)]">412</div></Mini>
      </>);
      default: return (<>
        <Mini className="left-0 top-3 w-[120px]"><div className="text-[10px] text-[var(--ct-muted)]">Overview</div><div className="mt-1"><MiniCols n={8} hi={7} /></div></Mini>
        <Mini className="right-0 top-12 w-[104px]"><div className="flex items-center gap-1.5"><Ring pct={64} size={18} stroke={3} /><span className="text-[12px] font-semibold text-[var(--ct-link)]">64%</span></div></Mini>
      </>);
    }
  })();
  return <div aria-hidden className="ct-snippet">{body}</div>;
}

// Nothing here yet: snippet art for the area, a 2–4 word title, at most one short line, one action.
export function Empty({ icon = "overview", tone, title, line, action, className = "" }: {
  icon?: IconName; tone?: Tone; title: string; line?: React.ReactNode; action?: React.ReactNode; className?: string;
}) {
  return (
    <div className={`ct-empty t-${toneOf(icon, tone)} ${className}`}>
      <SnippetArt kind={icon} />
      <h3>{title}</h3>
      {line && <div className="ct-meta max-w-[360px]">{line}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// A green check that draws in once: the "all clear" mark.
export function Clear({ title, line }: { title: string; line?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="ct-clear is-check">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg>
      </span>
      <div>
        <div className="text-[14px] font-semibold">{title}</div>
        {line && <div className="ct-meta mt-0.5">{line}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ navigation
// Page sections as tabs (Semrush: 16px, bold + blue underline on the open one). `needs` puts a small burnt-orange count after a label.
export function Tabs({ label, items }: { label: string; items: { href: string; label: string; active: boolean; needs?: number }[] }) {
  return (
    <nav aria-label={label} className="ct-tabs mb-5 overflow-x-auto">
      {items.map((i) => (
        <Link prefetch={false} key={i.href} href={i.href} aria-current={i.active ? "page" : undefined} className="ct-tab inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          {i.label}{i.needs ? <span className="ct-needs">{i.needs}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

// A few choices as one joined segmented control (Semrush: Visits | Unique Visitors | ...); the chosen one is blue-tinted.
export function Choice({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="ct-seg mb-4">
      {items.map((i) => (
        <Link prefetch={false} key={i.href} href={i.href} aria-current={i.active ? "page" : undefined}>{i.label}</Link>
      ))}
    </nav>
  );
}

// ------------------------------------------------------------------ buttons
// One button. 32px in page and card heads, 28px inside rows; 6px radius; 14/500. Order in a row:
// quiet, secondary, primary (one dark primary per view, at the right end). A link when `href` is given.
export type BtnKind = "primary" | "secondary" | "quiet" | "danger";
type BtnProps = { size?: 28 | 32; kind?: BtnKind; icon?: IconName; href?: string; className?: string; children?: React.ReactNode }
  & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">;
const btnClass = (size: 28 | 32, kind: BtnKind, className: string) =>
  `ct-btn${kind === "primary" ? " ct-btn-primary" : kind === "quiet" ? " ct-btn-quiet" : kind === "danger" ? " ct-btn-danger" : ""}${size === 28 ? " ct-btn-28" : ""} ${className}`;
export function Btn({ size = 32, kind = "secondary", icon, href, className = "", children, type = "button", ...rest }: BtnProps) {
  const cls = btnClass(size, kind, className);
  const inner = <>{icon && <Icon name={icon} size={16} />}{children}</>;
  if (href) return <Link prefetch={false} href={href} className={cls} aria-label={rest["aria-label"]} title={rest.title}>{inner}</Link>;
  return <button type={type} className={cls} {...rest}>{inner}</button>;
}

// Icon-only row action: 28px square, grey until pointed at; the name is the aria-label and the tooltip.
export function IconBtn({ icon, label, href, className = "", ...rest }: { icon: IconName; label: string; href?: string; className?: string }
  & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  const cls = `ct-icon-btn ${className}`;
  if (href) return <Link prefetch={false} href={href} className={cls} aria-label={label} title={label}><Icon name={icon} size={16} /></Link>;
  return <button type="button" className={cls} aria-label={label} title={label} {...rest}><Icon name={icon} size={16} /></button>;
}

// A row of buttons on one line, 8px apart, right-aligned by default (put the primary last).
export function BtnRow({ align = "end", className = "", children }: { align?: "start" | "end"; className?: string; children: React.ReactNode }) {
  return <div className={`ct-btnrow${align === "start" ? " is-start" : ""} ${className}`}>{children}</div>;
}

// ------------------------------------------------------------------ filters
// The filter bar above the title row: one white bar of blue words with a chevron ("2026-27 ⌄  VIII-A ⌄  Maths ⌄").
// No labels above controls; the name of each filter is its aria-label. `right` holds a search box if any.
export function FilterBar({ label = "Filters", right, className = "", children }: { label?: string; right?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className={`ct-filterbar ${className}`}>
      {children}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

// One filter. Either `items` (links; opens a small menu, no script needed) or `options` + `onChange`
// (a native select drawn as blue words, for client screens). `label` names the filter for screen readers.
type FilterOption = { value: string; label: string };
export function Filter(props: { label: string; className?: string } & (
  | { items: { href: string; label: string; active: boolean }[] }
  | { options: FilterOption[]; value: string; onChange: (value: string) => void; name?: string; disabled?: boolean }
)) {
  const { label, className = "" } = props;
  const clean = (t: string) => t.replace(/\s*★/g, ""); // the star (current year) reads as noise; the current year is the default anyway
  if ("items" in props) {
    const on = props.items.find((i) => i.active);
    return (
      <details className={`ct-filter-menu ${className}`}>
        <summary className="ct-filter" aria-label={`${label}: ${clean(on?.label ?? label)}`}><span className="ct-filter-k">{label}</span>{clean(on?.label ?? label)}<Icon name="chevron-down" size={14} /></summary>
        <div className="ct-menu" role="menu">
          {props.items.map((i) => (
            <Link prefetch={false} key={i.href} href={i.href} role="menuitem" aria-current={i.active ? "true" : undefined}>{clean(i.label)}</Link>
          ))}
        </div>
      </details>
    );
  }
  const { options, value, onChange, disabled } = props;
  // our own dropdown panel, not the browser's list (owner, 4 Dec)
  return <FilterSelect label={label} value={value} disabled={disabled} onChange={onChange} className={className}
    options={options.map((o) => ({ value: o.value, label: clean(o.label) }))} />;
}

// ------------------------------------------------------------------ chips
// A small status chip (22px, 6px radius, 12/600), only for problems and states: "No photo", "Leave", "A1".
// Cool tones only: ok (green), bad (burnt orange), neutral (grey), link (blue).
export function Chip({ tone = "neutral", title, children }: { tone?: "ok" | "bad" | "neutral" | "link"; title?: string; children: React.ReactNode }) {
  return <span className={`ct-chip is-${tone}`} title={title}>{children}</span>;
}

// ------------------------------------------------------------------ rows
// One person or item as a block (rule 9): square photo or initials, name 14/500, a mono code line, chips,
// figures on the right, 28px icon actions at the far right. 64px tall. With `href` the whole row opens it;
// actions stay clickable above the row link. `lead` sits before the photo (e.g. a roll number).
export function RowBlock({ name, title, photo, face = true, faceSize = 40, code, chips, aside, actions, href, lead, className = "" }: {
  name: string; title?: React.ReactNode; photo?: string | null; face?: boolean; faceSize?: number; code?: React.ReactNode; chips?: React.ReactNode;
  aside?: React.ReactNode; actions?: React.ReactNode; href?: string; lead?: React.ReactNode; className?: string;
}) {
  const shown = title ?? name;
  return (
    <div className={`ct-row${href ? " is-link" : ""} ${className}`}>
      {lead && <div className="ct-row-lead">{lead}</div>}
      {face && <Face name={name} photo={photo} size={faceSize} />}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {href ? <Link prefetch={false} href={href} className="ct-row-name ct-row-hit">{shown}</Link> : <span className="ct-row-name">{shown}</span>}
          {chips}
        </div>
        {code != null && <div className="ct-code mt-0.5">{code}</div>}
      </div>
      {aside && <div className="ct-row-aside">{aside}</div>}
      {actions && <div className="ct-row-tools">{actions}</div>}
    </div>
  );
}

// "Label: value" under a name (owner, 4 Dec: a bare "10" says nothing; write "Roll: 10").
export function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  if (v == null || v === "") return null;
  return <span className="mr-4 inline-block whitespace-nowrap"><span className="text-[var(--ct-muted)]">{k}: </span><span className="text-[var(--ct-text)]">{v}</span></span>;
}

// Tiles of RowBlocks (or any tiles) when the only job is to look at or tap people: 2 to 6 per row on desktop.
export function RowGrid({ cols = 4, className = "", children }: { cols?: 2 | 3 | 4 | 5 | 6; className?: string; children: React.ReactNode }) {
  const c = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5", 6: "lg:grid-cols-6" }[cols];
  return <div className={`ct-rowgrid grid grid-cols-1 sm:grid-cols-2 ${c} ${className}`}>{children}</div>;
}

// ------------------------------------------------------------------ forms
export function Fld({ label, htmlFor, hint, className = "", children }: { label: string; htmlFor?: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <label htmlFor={htmlFor} className="ct-label mb-1.5">{label}</label>
      {children}
      {hint && <span className="mt-1 text-[12px] text-[var(--ct-muted)]">{hint}</span>}
    </div>
  );
}

// Form controls on the .ct-input / .ct-select classes (forms only; filters use FilterBar). Full width by default.
export function Input({ className = "", ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) {
  return <input className={`ct-input w-full ${className}`} {...rest} />;
}
export function Select({ className = "", children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { ref?: React.Ref<HTMLSelectElement> }) {
  return <select className={`ct-select w-full ${className}`} {...rest}>{children}</select>;
}
export function Textarea({ className = "", ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) {
  return <textarea className={`ct-input ct-textarea w-full ${className}`} {...rest} />;
}

// The answer after a save: green dot when done, burnt orange words when it did not go through.
export function Note({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return ok
    ? <p role="status" className="ct-status ct-ok">{children}</p>
    : <p role="alert" className="text-[12px] font-medium text-[var(--ct-bad)]">{children}</p>;
}

// attendance builder
// A date or month filter drawn as blue words, for the FilterBar ("4 Dec 2026 ⌄"). `label` names it for screen readers.
export function FilterDate({ label, type = "date", value, onChange, max, className = "" }: {
  label: string; type?: "date" | "month"; value: string; onChange: (value: string) => void; max?: string; className?: string;
}) {
  // days read as Today / Yesterday / Tomorrow (owner, 4 Dec); months keep the browser's month picker
  if (type === "date") return <FilterDay label={label} value={value} onChange={onChange} max={max} className={className} />;
  return (
    <span className={`ct-filter ct-filter-date ${className}`}>
      <span className="ct-filter-k">{label}</span>
      <input type={type} aria-label={label} value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </span>
  );
}
