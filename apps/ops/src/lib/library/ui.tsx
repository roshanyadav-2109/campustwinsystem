import Link from "next/link";

// Small server-safe pieces shared by package D's pages (library, stores, front desk, gate).

/** Chooser between the units (branches, stores, gates) a person works in; keeps the rest of the query. */
export function UnitSwitch({ units, current, base, param = "u", label, all }: {
  units: { id: number; name: string }[]; current: number | null; base: string; param?: string; label: string; all?: string;
}) {
  if (units.length < 2 && !all) return null;
  const item = (href: string, on: boolean, text: string) => (
    <Link key={href} href={href} aria-current={on ? "page" : undefined}
      className={`rounded-md border px-2.5 py-1 text-[13px] ${on ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>
      {text}
    </Link>
  );
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5" role="navigation" aria-label={label}>
      <span className="mr-1 text-[12.5px] text-cx-muted">{label}</span>
      {all && item(base, current === null, all)}
      {units.map((u) => item(`${base}?${param}=${u.id}`, current === u.id, u.name))}
    </div>
  );
}

/** Section tabs that keep the chosen unit in the link. `at` is the current tab's path. */
export function SectionTabs({ items, at, qs }: { items: { href: string; label: string }[]; at: string; qs: string }) {
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Sections">
      {items.map((t) => {
        const on = at === t.href;
        return (
          <Link key={t.href} href={t.href + qs} aria-current={on ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] transition-colors ${on ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Small "read only" note for viewers. */
export function ReadOnlyNote({ show, what }: { show: boolean; what: string }) {
  if (!show) return null;
  return <p className="mb-3 rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13px] text-cx-text-2">You can look at {what} here, but not change anything.</p>;
}

export const money = (n: number | string | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: Number(n ?? 0) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const qty = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const dayOf = (ts: string | null | undefined) =>
  ts ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts)) : "";
