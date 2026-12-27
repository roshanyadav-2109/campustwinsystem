// CampusTwin shared parts, one place for every area, in the approved design (24 Dec 2026). What each is for: ./README.md.
// Styles: ct.css, and kit.css for the dashboard's look. Server and client safe. Newer pieces: ./kit.tsx.
import Link from "@/components/ui/hover-link";
import { Illustration, tellsMore, type ArtName } from "@/components/ui/empty";
import { Icon, type IconName } from "./icon";
import { Bar, Sign } from "./marks";
import { fade } from "./charts";
import { FilterSelect, FilterDay } from "./filter-menu";
import { FaceZoom } from "./face-zoom";
// Report charts (AreaTrend, Columns, BarList, Donut, StackBar) live in their own file; import them from here.
export * from "./charts";

// ------------------------------------------------------------------ colour
export type Tone = "blue" | "violet" | "teal" | "sky" | "slate" | "ok";
// Category palette (blues), in order, for parts of a whole (dots in legends and tables use the same order).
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
// A light grey section with no border: a title, optional quiet meta under it, actions on the right, and the body.
// A Card that opens a page gets a link in the head ONLY when `more` is passed with `href`; with `href` and no `more`
// the title itself is the link. A Card inside a Card is a white block. `icon` and `tone` are accepted and no longer drawn.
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

// Page title row: the title, actions on the right. back: a round arrow left of the title (its name is "Back to <label>"),
// only where the second menu is hidden or a record was opened from a list.
export function PageHead({ title, sub, back, children }: { title: string; sub?: React.ReactNode; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    // Owner, 25 Dec 2026: no back arrow anywhere, and no page title on a section page (the menu already says where you are).
    // An item page (one opened from a list, given `back`) keeps its item's name, as content, without the arrow.
    <header className={`kc-head mb-4 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2${back || sub || children ? "" : " kc-head-none"}`}>
      <h1 className={back ? "ct-h1 min-w-0" : "sr-only"}>{title}</h1>
      {/* no explanation under a title; only a state (View only, Holiday) may stand beside it */}
      {sub && typeof sub !== "string" && <div className="flex items-center gap-2 text-[13px] text-[var(--ct-muted)]">{sub}</div>}
      {children && <div className="kc-head-end ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

// ------------------------------------------------------------------ figures
// A small (?) with the explanation on hover, beside a figure's label.
export function Info({ text }: { text: string }) {
  return (
    <span className="ct-info inline-flex" title={text} aria-label={text} role="img">
      <Icon name="info" size={14} />
    </span>
  );
}

// Change since the last period: a bold figure with a solid arrow, green when it is better, red when it is worse.
export function Delta({ pct, upIsGood = true }: { pct: number | null; upIsGood?: boolean }) {
  if (pct === null || !Number.isFinite(pct)) return null;
  const good = pct === 0 ? "flat" : (pct > 0) === upIsGood ? "good" : "bad";
  return (
    <span className={`ct-delta ${good}`}>
      {pct !== 0 && <Icon name={pct > 0 ? "solid-arrow-up" : "solid-arrow-down"} size={16} />}<span className="sr-only">{pct > 0 ? "up" : pct < 0 ? "down" : "no change"}</span>{Math.abs(pct)}%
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

// A state in words ("Good", "Low"): settled gets a green tick, a problem a red mark, anything else is the word alone.
export function Badge({ tone = "slate", children }: { tone?: Tone | "warn" | "bad"; children: React.ReactNode }) {
  return <Chip tone={tone === "ok" ? "ok" : tone === "warn" || tone === "bad" ? "bad" : "neutral"}>{children}</Chip>;
}

// ------------------------------------------------------------------ small charts
// Parts of a whole: one split bar in the category palette and a legend of round dots with values.
export function Split({ parts, label, legend = true }: { parts: { key: string; label: string; value: number; text: string; color: string }[]; label: string; legend?: boolean }) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0);
  return (
    <div>
      <div className="ct-split" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.text}`).join(", ")}`}>
        {total > 0 && parts.map((p, i) => p.value > 0 && (
          <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: fade(p.color, "right", true), animationDelay: `${i * 60}ms` }} />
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

// A share of a whole (72% have a photo): a thin bar. (It was a ring; circles are no longer used for figures.)
export function Ring({ pct, size = 22, label }: { pct: number; size?: number; stroke?: number; label?: string }) {
  return <Bar pct={pct} label={label ?? `${Math.round(pct)}%`} width={Math.max(48, size * 1.6)} />;
}

// A score out of 100 (attendance, fees collected): a thin bar, red below `low`.
export function Gauge({ pct, size = 44, label, low = 75 }: { pct: number; size?: number; label?: string; good?: number; low?: number }) {
  return <Bar pct={pct} bad={pct > 0 && pct < low} label={label ?? `${Math.round(pct)} out of 100`} width={Math.max(48, size * 1.4)} />;
}

// ------------------------------------------------------------------ people
// A round photo, or the person's initials on grey until there is one.
// Without a photo (owner, 25 Dec 2026): no letter circles. A person gets the default picture for their gender; an office or
// position (School Office, Principal's Desk, Exam cell, Accounts…) gets the one common official picture.
export type FaceKind = "male" | "female" | "person" | "official";
export const faceKind = (gender?: string | null): FaceKind => {
  const g = (gender ?? "").trim().toLowerCase();
  return g === "male" || g === "m" ? "male" : g === "female" || g === "f" ? "female" : "person";
};
/** True for a sender that is an office or a post rather than a person. */
export const isOfficial = (name: string) => /\b(office|desk|cell|department|accounts|administration|admin|principal'?s|management|committee|school|college|university|institute)\b/i.test(name);
export function Face({ name, photo, size = 32, gender, official, still }: { name: string; photo?: string | null; size?: number; gender?: string | null; official?: boolean; /** no click to zoom: for a face inside a button */ still?: boolean }) {
  const kind: FaceKind = official ?? isOfficial(name) ? "official" : faceKind(gender);
  // small faces (in lists, threads, tags, stacks) are circles; bigger profile and ID photos stay square (owner, 5 Dec)
  if (size <= 32) return <span className="ct-face-sm">{faceOf(name, photo, size, kind, still)}</span>;
  return faceOf(name, photo, size, kind, still);
}
function faceOf(name: string, photo: string | null | undefined, size: number, kind: FaceKind, still?: boolean) {
  // eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here
  if (photo && still && kind !== "official") return <img src={photo} alt="" width={size} height={size} loading="lazy" className="ct-face" style={{ width: size, height: size }} />;
  if (photo && kind !== "official") return <FaceZoom src={photo} name={name} size={size} />; // click for a big view
  return <Portrait name={name} size={size} kind={kind} />;
}

function Portrait({ name, size, kind }: { name: string; size: number; kind: FaceKind }) {
  return <img src={`/brand/avatars/${kind}.svg`} alt={kind === "official" ? name : `${name}, no photo yet`} width={size} height={size} className="ct-face ct-face-def" style={{ width: size, height: size }} />;
}

// ------------------------------------------------------------------ states
const ART: Partial<Record<IconName, ArtName>> = { exams: "no-marks", calendar: "no-school-year", transport: "no-bus", classes: "no-students", notebook: "no-homework", fees: "no-bills", announcements: "no-notices", library: "library-empty" };
// Nothing here yet: a picture, one plain line, one action (`line` shows only where the page is blocked or not set up). art picks another picture (public/art).
export function Empty({ icon = "overview", art, title, line, action, className = "" }: {
  icon?: IconName; art?: ArtName; tone?: Tone; title: string; line?: React.ReactNode; action?: React.ReactNode; className?: string;
}) {
  const pic = art ?? ART[icon] ?? "nothing-yet";
  return (
    <div className={`ct-empty ${className}`}>
      <Illustration name={pic} size={170} className="mb-2" />
      <h3>{title}</h3>
      {line && tellsMore(pic) && <div className="ct-meta max-w-[360px]">{line}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// All clear: a green tick and the words.
export function Clear({ title, line }: { title: string; line?: React.ReactNode }) {
  return <Empty art="all-done" title={title} line={line} />;
}

// ------------------------------------------------------------------ navigation
// Page sections as tabs: soft sky on the open one. `needs`: how many things wait there.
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

// A few views of the same page, side by side; the open one is soft sky.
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
// One button. size 32 (the normal one, drawn 44 high on desktop) and 28 (inside rows and bars, drawn 34 high); the names are old.
// primary: the one main step of the page, red. secondary: side jobs, grey. quiet: cancel, leave. danger: delete, grey with a
// red icon (pass icon="trash"); the red button is only in the question after it (ConfirmDialog in ./kit). A link when `href` is given.
export type BtnKind = "primary" | "secondary" | "quiet" | "danger";
type BtnProps = { size?: 28 | 32; kind?: BtnKind; icon?: IconName; href?: string; className?: string; children?: React.ReactNode }
  & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">;
export const btnClass = (size: 28 | 32, kind: BtnKind, className: string) =>
  `ct-btn${kind === "primary" ? " ct-btn-primary" : kind === "quiet" ? " ct-btn-quiet" : kind === "danger" ? " ct-btn-danger" : ""}${size === 28 ? " ct-btn-28" : ""} ${className}`;
export function Btn({ size = 32, kind = "secondary", icon, href, className = "", children, type = "button", ...rest }: BtnProps) {
  const cls = btnClass(size, kind, className);
  const inner = <>{icon && <Icon name={icon} size={18} />}{children}</>;
  if (href) return <Link prefetch={false} href={href} className={cls} aria-label={rest["aria-label"]} title={rest.title}>{inner}</Link>;
  return <button type={type} className={cls} {...rest}>{inner}</button>;
}

// Icon-only action, no fill until pointed at; the name is the aria-label and the tooltip.
export function IconBtn({ icon, label, href, className = "", ...rest }: { icon: IconName; label: string; href?: string; className?: string }
  & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  const cls = `ct-icon-btn ${className}`;
  if (href) return <Link prefetch={false} href={href} className={cls} aria-label={label} title={label}><Icon name={icon} size={18} /></Link>;
  return <button type="button" className={cls} aria-label={label} title={label} {...rest}><Icon name={icon} size={18} /></button>;
}

// A row of buttons on one line, 8px apart, right-aligned by default (put the primary last).
export function BtnRow({ align = "end", className = "", children }: { align?: "start" | "end"; className?: string; children: React.ReactNode }) {
  return <div className={`ct-btnrow${align === "start" ? " is-start" : ""} ${className}`}>{children}</div>;
}

// ------------------------------------------------------------------ filters
// The filters above a table, in one row. clear: a link or a function that puts every filter back to its normal choice; pass it
// only while something is changed. `right` holds a search box if any.
export function FilterBar({ label = "Filters", right, clear, className = "", children }: { label?: string; right?: React.ReactNode; clear?: string | (() => void) | null; className?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className={`ct-filterbar ${className}`}>
      {children}
      {typeof clear === "string" ? <Link prefetch={false} href={clear} className="kc-clear">Clear</Link> : clear && <button type="button" className="kc-clear" onClick={clear}>Clear</button>}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

// One filter. Either `items` (links; opens a small menu, no script needed) or `options` + `onChange`
// (for client screens). changed: not on its normal choice, so the words turn bold.
type FilterOption = { value: string; label: string };
export function Filter(props: { label: string; changed?: boolean; className?: string } & (
  | { items: { href: string; label: string; active: boolean }[] }
  | { options: FilterOption[]; value: string; onChange: (value: string) => void; name?: string; disabled?: boolean }
)) {
  const { label, changed, className = "" } = props;
  const clean = (t: string) => t.replace(/\s*★/g, ""); // the star (current year) reads as noise; the current year is the default anyway
  if ("items" in props) {
    const on = props.items.find((i) => i.active);
    return (
      <details className={`ct-filter-menu ${className}`}>
        <summary className={`ct-filter${changed ? " is-changed" : ""}`} aria-label={`${label}: ${clean(on?.label ?? label)}`}><span className="ct-filter-k">{label}</span>{clean(on?.label ?? label)}<Icon name="chevron-down" size={12} /></summary>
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
  return <FilterSelect label={label} changed={changed} value={value} disabled={disabled} onChange={onChange} className={className}
    options={options.map((o) => ({ value: o.value, label: clean(o.label) }))} />;
}

// ------------------------------------------------------------------ chips
// A state in a list or beside a name, without a pill. ok: a green tick and the word. bad: a red mark and the word, for
// something that needs doing. neutral and link: the word alone.
export function Chip({ tone = "neutral", title, children }: { tone?: "ok" | "bad" | "neutral" | "link"; title?: string; children: React.ReactNode }) {
  return <span className="kc-word" data-tone={tone === "ok" || tone === "bad" ? tone : undefined} title={title}>{tone === "ok" ? <Sign kind="ok" size={18} /> : tone === "bad" ? <Icon name="warning-circle" size={18} /> : null}{children}</span>;
}

// ------------------------------------------------------------------ rows
// One person or item as a block (rule 9): a round photo or initials, the name in bold, a mono code line, chips,
// figures on the right, 28px icon actions at the far right. 64px tall. With `href` the whole row opens it;
// actions stay clickable above the row link. `lead` sits before the photo (e.g. a roll number).
export function RowBlock({ name, title, photo, gender, face = true, faceSize = 40, code, chips, aside, actions, href, lead, className = "" }: {
  name: string; title?: React.ReactNode; photo?: string | null; gender?: string | null; face?: boolean; faceSize?: number; code?: React.ReactNode; chips?: React.ReactNode;
  aside?: React.ReactNode; actions?: React.ReactNode; href?: string; lead?: React.ReactNode; className?: string;
}) {
  const shown = title ?? name;
  return (
    <div className={`ct-row${href ? " is-link" : ""} ${className}`}>
      {lead && <div className="ct-row-lead">{lead}</div>}
      {face && <Face name={name} photo={photo} gender={gender} size={faceSize} />}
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
// error: the problem in words, saying what to do; it takes the place of the hint, with a red mark.
export function Fld({ label, htmlFor, hint, error, className = "", children }: { label: string; htmlFor?: string; hint?: string; error?: string | null; className?: string; children: React.ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <label htmlFor={htmlFor} className="ct-label mb-1.5">{label}</label>
      {children}
      {error ? <p id={htmlFor && `${htmlFor}-error`} role="alert" className="kc-warn mt-2"><Icon name="warning-circle" size={18} />{error}</p>
        : hint && <span className="kc-hint">{hint}</span>}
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

// The answer after a save: a green tick when it is done, a red mark when it did not go through. The words are black.
export function Note({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return ok
    ? <p role="status" className="kc-fine"><Sign kind="ok" size={18} />{children}</p>
    : <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{children}</p>;
}

// attendance builder
// A date or month filter for the FilterBar ("4 Dec 2026 ⌄"). `label` names it for screen readers.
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
