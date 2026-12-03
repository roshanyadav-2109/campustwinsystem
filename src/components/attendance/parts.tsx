// Small building blocks for the attendance pages, in the new visual language
// (docs/design/campustwin/visual-language.md). Works in server and client components.
// Candidates for src/ui once a second area needs them: Card, Face, Empty, Clear, PageHead.
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "@/components/console/icons";

// A white card: 16px icon + 14px title, an optional quiet link or slot on the right, then its body.
export function Card({ icon, title, href, more = "Open", right, className = "", children }: {
  icon?: IconName; title?: string; href?: string; more?: string; right?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={`ct-card flex flex-col p-5 ${className}`}>
      {(title || icon) && (
        <div className="ct-card-head">
          {icon && <Icon name={icon} size={16} className="ct-ico" />}
          {title && <h2>{title}</h2>}
          {href ? <Link href={href} className="ct-more">{more}<Icon name="chevron-right" size={14} /></Link>
            : right ? <span className="ml-auto flex items-center gap-2">{right}</span> : null}
        </div>
      )}
      {children}
    </section>
  );
}

// Page title row: title + one quiet line under it, actions on the right.
export function PageHead({ title, sub, back, children }: { title: string; sub?: React.ReactNode; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
      <div>
        {back && (
          <Link prefetch={false} href={back.href} className="ct-more -ml-1.5 mb-2 pl-1">
            <Icon name="chevron-left" size={14} />{back.label}
          </Link>
        )}
        <h1 className="ct-h1">{title}</h1>
        {sub && <p className="ct-sub mt-1">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

// The student's photo, or initials, in a softly rounded square (same as the Students register).
export function Face({ name, photo, size = 32 }: { name: string; photo?: string | null; size?: number }) {
  const initials = name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here
    <img src={photo} alt="" width={size} height={size} loading="lazy" className="ct-face" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="ct-face" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>{initials}</span>
  );
}

// A green check that draws in once: the "all clear" mark.
export function Clear({ title, line }: { title: string; line?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-3 pt-4">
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

// Empty: one short line and one next step, never a blank card.
export function Empty({ title, line, action }: { title: string; line?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="py-10 text-center">
      <div className="text-[15px] font-semibold">{title}</div>
      {line && <div className="ct-meta mt-1">{line}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// Progress to a total: 6px track, ink fill (green when complete).
export function Track({ pct, className = "" }: { pct: number; className?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  return <div className={`ct-track ${w >= 100 ? "is-done " : ""}${className}`}><i style={{ width: `${w}%` }} /></div>;
}

export const fmtNum = (n: number) => Number(n).toLocaleString("en-IN");
// 92.5 -> "92.5", 90 -> "90"
export const fmtPct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
