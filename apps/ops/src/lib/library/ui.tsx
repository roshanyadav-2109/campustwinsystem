import Link from "next/link";
import { PickMenu, pick } from "@/components/ui";

// Small server-safe pieces shared by the library, stores, front desk, gate and machine pages.

/** Chooser between the units (branches, stores, gates) a person works in; keeps the rest of the query. */
export function UnitSwitch({ units, current, base, param = "u", label, all }: {
  units: { id: number; name: string }[]; current: number | null; base: string; param?: string; label: string; all?: string;
}) {
  if (units.length < 2 && !all) return null;
  const items = [
    ...(all ? [{ href: base, label: all, on: current === null }] : []),
    ...units.map((u) => ({ href: `${base}?${param}=${u.id}`, label: u.name, on: current === u.id })),
  ];
  return <div className="mb-4 print:hidden"><PickMenu label={label} value={items.find((i) => i.on)?.label ?? "All"} items={items} /></div>;
}

/** Pages inside one page of Settings (attendance machines). `at` is the open one. */
export function SectionTabs({ items, at, qs }: { items: { href: string; label: string }[]; at: string; qs: string }) {
  return (
    <nav className="mb-4 flex gap-1.5 overflow-x-auto" aria-label="Sections">
      {items.map((t) => {
        const on = at === t.href;
        return (
          <Link key={t.href} href={t.href + qs} aria-current={on ? "page" : undefined}
            className={`shrink-0 ${pick(on)}`}>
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
  return <p className="mb-3 text-[13.5px] text-cx-text-2">You can look at {what} here, but not change anything.</p>;
}

export const money = (n: number | string | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: Number(n ?? 0) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const qty = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const dayOf = (ts: string | null | undefined) =>
  ts ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts)) : "";
