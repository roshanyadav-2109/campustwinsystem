// Small building blocks for the Fees screens, in the new visual language
// (docs/design/campustwin/visual-language.md, src/ui/ct.css). Server and client safe.
// Candidates to move to a shared place once other areas need them: Panel, Fld, Note, Empty, Face, Choice, Tabs.
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "@/components/console/icons";

// A white card: optional icon + short title, things on the right, then the body.
export function Panel({ title, icon, meta, right, className = "", children, id }: {
  title?: React.ReactNode; icon?: IconName; meta?: React.ReactNode; right?: React.ReactNode; className?: string; children?: React.ReactNode; id?: string;
}) {
  return (
    <section id={id} className={`ct-card p-5 ${className}`}>
      {(title || right) && (
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-2">
          {icon && <Icon name={icon} size={16} className="text-[var(--ct-text-2)]" />}
          {title && <h2 className="text-[14px] font-semibold">{title}</h2>}
          {meta && <span className="ct-meta">{meta}</span>}
          {right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

// A label over its control, with an optional short hint under it.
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

// Nothing here yet: say so plainly, and offer the next step.
export function Empty({ title, next, className = "" }: { title: string; next?: React.ReactNode; className?: string }) {
  return (
    <div className={`py-8 text-center ${className}`}>
      <div className="text-[15px] font-semibold">{title}</div>
      {next && <div className="ct-meta mt-1">{next}</div>}
    </div>
  );
}

// Initials in a softly rounded square (the same face as the Students register).
export function Face({ name, size = 32 }: { name: string; size?: number }) {
  const initials = name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return <span aria-hidden className="ct-face" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>{initials}</span>;
}

// Page sections as tabs (crimson marker on the open one). `needs` puts a small amber count after a label.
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

// A few choices as buttons; the chosen one is grey (a parent's children).
export function Choice({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-2">
      {items.map((i) => (
        <Link prefetch={false} key={i.href} href={i.href} aria-current={i.active ? "page" : undefined}
          className={`ct-btn ${i.active ? "border-transparent! bg-[var(--ct-paper-on)]! font-semibold!" : ""}`}>{i.label}</Link>
      ))}
    </nav>
  );
}

// A figure, faint when it is zero.
export function Fig({ value, text, size = 24, className = "" }: { value: number; text: string; size?: number; className?: string }) {
  return <span className={`ct-fig${value ? "" : " is-zero"} ${className}`} style={{ fontSize: size }}>{text}</span>;
}

// Parts of a whole: one 8px split bar and a legend of dots with values.
export function Split({ parts, label }: { parts: { key: string; label: string; value: number; text: string; color: string }[]; label: string }) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0);
  return (
    <div>
      <div className="ct-split" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.text}`).join(", ")}`}>
        {total > 0 && parts.map((p, i) => p.value > 0 && (
          <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color, animationDelay: `${i * 60}ms` }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {parts.map((p) => (
          <span key={p.key} className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: p.color }} />{p.label} <span className="tabular-nums text-[var(--ct-text-2)]">{p.text}</span></span>
        ))}
      </div>
    </div>
  );
}

// Progress to a total: 6px track, green when complete.
export function Track({ done, total, className = "" }: { done: number; total: number; className?: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
  return <div className={`ct-track${total > 0 && done >= total ? " is-done" : ""} ${className}`}><i style={{ width: `${pct}%` }} /></div>;
}

// The data palette (sequential ink), darkest first.
export const INK = ["var(--ct-ink)", "#5b5b63", "#a3a3ab", "var(--ct-line-strong)"] as const;

// Classes reused across the fee forms.
export const INPUT = "ct-input w-full";
export const SELECT = "ct-select w-full";
const OFF = "disabled:cursor-not-allowed disabled:opacity-50";
export const BTN = `ct-btn ${OFF}`;
export const BTN_PRIMARY = `ct-btn ct-btn-primary ${OFF}`;
export const BTN_SM = `ct-btn h-7! px-2.5! text-[12.5px]! ${OFF}`;
export const BTN_QUIET = `ct-btn ct-btn-quiet h-7! px-2.5! text-[12.5px]! ${OFF}`;
