// CampusTwin shared parts (desktop), one place for every area. Rules: docs/design/campustwin/visual-language.md
// ("Decisions: Semrush cards" and "Meaningful marks"). Styles: src/ui/ct.css. Server and client safe.
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "@/components/console/icons";

// ------------------------------------------------------------------ colour
export type Tone = "blue" | "violet" | "teal" | "sky" | "slate" | "ok";
// Category palette, in order, for parts of a whole (dots in legends and tables use the same order).
export const CAT = ["var(--ct-c1)", "var(--ct-c2)", "var(--ct-c3)", "var(--ct-c4)", "var(--ct-c5)"] as const;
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
// actions on the right) over a faint rule, a 20px body, and an optional small outline "View details" button
// in the head, top right (owner, 4 Dec: no lone button at the bottom of a card). No icon tiles in the head (Semrush has none); `icon` only picks the area tone for charts.
export function Card({ icon, tone, title, count, meta, tag, right, href, more = "View details", id, flush, className = "", children }: {
  icon?: IconName; tone?: Tone; title?: React.ReactNode; count?: React.ReactNode; meta?: React.ReactNode; tag?: string;
  right?: React.ReactNode; href?: string; more?: string; id?: string; flush?: boolean; className?: string; children?: React.ReactNode;
}) {
  const t = toneOf(icon, tone);
  return (
    <section id={id} className={`ct-card t-${t} flex flex-col ${className}`}>
      {tag && <span className="ct-sectag">{tag}</span>}
      {!tag && (title || right || href) && (
        <div className="ct-card-head flex-wrap">
          {title && <h2>{title}{count != null && <small>{count}</small>}</h2>}
          {meta && <span className="ct-meta">{meta}</span>}
          {(right || href) && (
            <div className="ml-auto flex flex-wrap items-center gap-3">
              {right}
              {href && <Link prefetch={false} href={href} className="ct-more ml-0!">{more}<span aria-hidden>›</span></Link>}
            </div>
          )}
        </div>
      )}
      <div className={`ct-card-body ${tag ? "pt-12" : ""} ${flush ? "p-0!" : ""}`}>
        {children}
        {tag && href && <div className="pt-4"><Link prefetch={false} href={href} className="ct-more ml-0!">{more}<span aria-hidden>›</span></Link></div>}
      </div>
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
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        {back && (
          <Link prefetch={false} href={back.href} className="ct-more ml-[-6px]! self-center pl-1">
            <Icon name="chevron-left" size={14} />{back.label}
          </Link>
        )}
        <h1 className="ct-h1">{title}</h1>
        {sub && <span className="text-[14px] text-[var(--ct-muted)]">{sub}</span>}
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
      {pct !== 0 && <Icon name={pct > 0 ? "arrow-up" : "arrow-down"} size={12} />}{pct > 0 ? "+" : pct < 0 ? "−" : ""}{Math.abs(pct)}%
    </span>
  );
}

// One figure: label (+ info) above, value (blue when it opens a page), an inline delta, a mark or a note.
// The NAME is black and regular; the VALUE is bold and coloured by meaning: blue when it opens a page,
// green for money in / good, amber for due, burnt orange for overdue / bad, ink when neutral.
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
        {href ? <Link prefetch={false} href={href} className={cls} style={{ fontSize: size }}>{value}</Link>
          : <span className={cls} style={{ fontSize: size }}>{value}</span>}
        {delta != null && <Delta pct={delta} upIsGood={upIsGood} />}
      </div>
      {note && <div className="ct-meta mt-1.5">{note}</div>}
    </div>
  );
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
    ok: ["var(--ct-ok-soft)", "var(--ct-ok)"], warn: ["var(--ct-warn-soft)", "var(--ct-warn)"], bad: ["var(--ct-bad-soft)", "var(--ct-bad)"],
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
// ₹ chip beside money: green = money in / collected, neutral = billed, amber = due, burnt orange = overdue.
function MoneyArt({ kind = "billed", size = 22, symbol = "₹" }: { kind?: "in" | "billed" | "due" | "overdue"; size?: number; symbol?: string }) {
  const c = { in: ["var(--ct-ok-soft)", "var(--ct-ok)"], billed: ["#eef0f4", "#4b5263"], due: ["var(--ct-warn-soft)", "var(--ct-warn)"], overdue: ["var(--ct-bad-soft)", "var(--ct-bad)"] }[kind];
  return <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-[6px] font-semibold" style={{ width: size, height: size, background: c[0], color: c[1], fontSize: Math.round(size * 0.6) }}>{symbol}</span>;
}

// Payment modes and gateways. We draw neutral marks to our spec (no altered or unlicensed brand logos):
// a short word in a small rounded box, coloured only by the kind of payment.
const MODE: Record<string, { word: string; tone: Tone }> = {
  upi: { word: "UPI", tone: "violet" }, cash: { word: "₹", tone: "ok" }, card: { word: "Card", tone: "blue" }, cheque: { word: "Chq", tone: "slate" },
  bank: { word: "Bank", tone: "sky" }, neft: { word: "NEFT", tone: "sky" }, rtgs: { word: "RTGS", tone: "sky" }, online: { word: "Web", tone: "teal" },
  razorpay: { word: "Rzp", tone: "blue" }, cashfree: { word: "CF", tone: "teal" }, payu: { word: "PayU", tone: "ok" }, dd: { word: "DD", tone: "slate" },
};
function ModeArt({ mode, size = 22 }: { mode: string | null | undefined; size?: number }) {
  const key = (mode ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const m = MODE[key] ?? MODE[Object.keys(MODE).find((k) => key.includes(k)) ?? ""] ?? { word: (mode ?? "?").slice(0, 3), tone: "slate" as Tone };
  return (
    <span aria-hidden className={`t-${m.tone} inline-flex shrink-0 items-center justify-center rounded-[6px] px-1 font-bold tracking-[-0.02em]`}
      style={{ minWidth: size, height: size, fontSize: m.word.length > 3 ? 9.5 : 10.5, background: "var(--tone-soft)", color: "var(--tone-ink)" }}>{m.word}</span>
  );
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

// Owner, 3 Dec 2026: no small icon tiles or marks inside cards (Semrush has none). The ₹ stays in the figure's
// text and colour. These keep their signatures so callers compile, and draw nothing in working screens.
export function MoneyMark(_: { kind?: "in" | "billed" | "due" | "overdue"; size?: number; symbol?: string }) { void _; return null; }
export function ModeMark(_: { mode: string | null | undefined; size?: number }) { void _; return null; }
export function ChannelMark(_: { channel: string | null | undefined; size?: number }) { void _; return null; }
void ModeArt;

// ------------------------------------------------------------------ people
// Photo or initials in a softly rounded square; initials get a calm tint picked from the name.
const FACE_TONES: Tone[] = ["blue", "violet", "teal", "sky", "slate"];
export function Face({ name, photo, size = 32 }: { name: string; photo?: string | null; size?: number }) {
  const initials = name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here
    return <img src={photo} alt="" width={size} height={size} loading="lazy" className="ct-face" style={{ width: size, height: size }} />;
  }
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const t = FACE_TONES[h % FACE_TONES.length];
  return <span aria-hidden className={`ct-face t-${t}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: "var(--tone-soft)", color: "var(--tone-ink)" }}>{initials}</span>;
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
        <Mini className="right-0 top-12 w-[116px]"><div className="flex items-center gap-1.5"><ChannelArt channel="phone" size={16} /><span className="text-[10px] font-semibold">Call back</span></div><span className="mt-1 inline-flex rounded-[4px] bg-[var(--ct-warn-soft)] px-1.5 text-[9.5px] font-semibold text-[var(--ct-warn)]">Today</span></Mini>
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

// Start / call-to-action card: icon in a soft tinted circle, a bold 2–4 word title, ONE short line, "Start now →".
export function StartCard({ icon, tone, title, line, href, cta = "Start now" }: { icon: IconName; tone?: Tone; title: string; line?: string; href: string; cta?: string }) {
  return (
    <Link prefetch={false} href={href} className={`ct-card ct-card-link t-${toneOf(icon, tone)} group flex flex-col gap-3 p-5`}>
      <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: "var(--tone-soft)", color: "var(--tone-ink)" }}><Icon name={icon} size={18} /></span>
      <span className="text-[15px] font-semibold text-[var(--ct-text)]">{title}</span>
      {line && <span className="text-[13px] text-[var(--ct-text-2)]">{line}</span>}
      <span className="mt-auto inline-flex items-center gap-1 text-[14px] font-medium text-[var(--ct-link)]">{cta}<span aria-hidden className="transition-transform duration-150 group-hover:translate-x-0.5">→</span></span>
    </Link>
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
        <div className="text-[15px] font-semibold">{title}</div>
        {line && <div className="ct-meta mt-0.5">{line}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ navigation
// Page sections as tabs (Semrush: 16px, bold + blue underline on the open one). `needs` puts a small amber count after a label.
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

// The answer after a save: green dot when done, burnt orange words when it did not go through.
export function Note({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return ok
    ? <p role="status" className="ct-status ct-ok">{children}</p>
    : <p role="alert" className="text-[13px] font-medium text-[var(--ct-bad)]">{children}</p>;
}
