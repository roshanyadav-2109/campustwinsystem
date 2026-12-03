// Small parts for the Admissions pages in the new visual language (docs/design/campustwin/visual-language.md).
// Kept here until they are promoted to a shared place; nothing here reads the old ink/hair/panel tokens.
import Link from "@/components/ui/hover-link";
import { Icon } from "@/components/console/icons";

// Page title row: title, a short line under it, a quiet way back, and the page's buttons on the right.
export function AdmHead({ title, sub, back, actions }: {
  title: string; sub?: React.ReactNode; back?: { href: string; label: string }; actions?: React.ReactNode;
}) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
      <div>
        {back && (
          <Link href={back.href} className="ct-more mb-1 !ml-[-6px]">
            <Icon name="chevron-left" size={14} />{back.label}
          </Link>
        )}
        <h1 className="ct-h1">{title}</h1>
        {sub && <p className="ct-sub mt-1">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// A plain empty or no-access state: one short line, an optional second line, one next step.
export function Plain({ title, hint, next }: { title: string; hint?: string; next?: { href: string; label: string } }) {
  return (
    <div className="mx-auto max-w-[1240px]">
      <section className="ct-card px-5 py-12 text-center">
        <div className="text-[15px] font-semibold">{title}</div>
        {hint && <p className="ct-meta mx-auto mt-1 max-w-[460px]">{hint}</p>}
        {next && <Link href={next.href} className="ct-meta ct-link mt-2 inline-block">{next.label}</Link>}
      </section>
    </div>
  );
}

// The line after a save: green with a dot when it worked, amber with a dot when something needs fixing.
export type Msg = { ok: boolean; text: string } | null;
export function SaveLine({ m, className = "" }: { m: Msg; className?: string }) {
  if (!m || !m.text) return null;
  return <span role={m.ok ? "status" : "alert"} className={`ct-status ${m.ok ? "ct-ok" : "ct-warn"} ${className}`}>{m.text}</span>;
}

// A white card with the standard head row (icon, title, optional right side).
export function AdmCard({ icon, title, right, className = "", children }: {
  icon?: Parameters<typeof Icon>[0]["name"]; title: string; right?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={`ct-card p-5 ${className}`}>
      <div className="ct-card-head">
        {icon && <Icon name={icon} size={16} className="ct-ico" />}
        <h2>{title}</h2>
        {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      {children}
    </section>
  );
}
